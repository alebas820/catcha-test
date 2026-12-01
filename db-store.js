const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {Pool}=require("pg");

function nowIso(){return new Date().toISOString();}

function poolOptions(connectionString,max=Number(process.env.DATABASE_POOL_MAX||10)){
  return {
    connectionString,
    ssl:process.env.PGSSLMODE==="disable" ? false : (connectionString.includes("sslmode=require") ? {rejectUnauthorized:false} : undefined),
    max,
    idleTimeoutMillis:30000,
    connectionTimeoutMillis:Number(process.env.DATABASE_CONNECTION_TIMEOUT_MS||10000)
  };
}

class Store {
  constructor(options){
    this.databaseUrl=options.databaseUrl;
    this.migrationDatabaseUrl=options.migrationDatabaseUrl;
    this.root=options.root;
    this.dataDirectory=options.dataDirectory;
    this.production=options.production;
    this.pool=this.databaseUrl ? new Pool(poolOptions(this.databaseUrl)) : null;
  }

  async initialize(){
    if(!this.databaseUrl){
      if(this.production) throw new Error("DATABASE_URL is required in production.");
      await fs.promises.mkdir(this.dataDirectory,{recursive:true});
      return {mode:"json",persistent:false};
    }
    const migrationPool=this.migrationDatabaseUrl && this.migrationDatabaseUrl!==this.databaseUrl
      ? new Pool(poolOptions(this.migrationDatabaseUrl,1))
      : this.pool;
    try{
      await this.migrate(migrationPool);
    }finally{
      if(migrationPool!==this.pool) await migrationPool.end();
    }
    return {mode:"postgres",persistent:true};
  }

  async migrate(pool=this.pool){
    const sql=[
      `CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY,
        username TEXT NOT NULL,
        username_key TEXT NOT NULL UNIQUE,
        password_salt TEXT,
        password_hash TEXT,
        role TEXT NOT NULL DEFAULT 'user',
        active BOOLEAN NOT NULL DEFAULT true,
        source TEXT NOT NULL DEFAULT 'admin',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        username TEXT NOT NULL,
        account_key TEXT NOT NULL,
        role TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `CREATE INDEX IF NOT EXISTS sessions_account_key_idx ON sessions(account_key)`,
      `CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at)`,
      `CREATE TABLE IF NOT EXISTS user_data (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        account_key TEXT NOT NULL UNIQUE,
        data JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE IF NOT EXISTS saved_businesses (
        id UUID PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        business_id TEXT NOT NULL,
        data JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE(user_id,business_id)
      )`,
      `CREATE TABLE IF NOT EXISTS subscriptions (
        id UUID PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        plan TEXT NOT NULL DEFAULT 'starter',
        status TEXT NOT NULL DEFAULT 'active',
        starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id UUID PRIMARY KEY,
        actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        action TEXT NOT NULL,
        target_account_key TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`
    ];
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      for(const statement of sql) await client.query(statement);
      await client.query("INSERT INTO schema_migrations(version) VALUES (1) ON CONFLICT(version) DO NOTHING");
      await client.query("COMMIT");
    }catch(error){
      await client.query("ROLLBACK");
      throw error;
    }finally{
      client.release();
    }
  }

  async backupJsonBeforeMigration(){
    if(!this.databaseUrl) return null;
    await fs.promises.mkdir(this.dataDirectory,{recursive:true});
    const stamp=new Date().toISOString().replace(/[:.]/g,"-");
    const backupDir=path.join(this.dataDirectory,"backups",stamp);
    await fs.promises.mkdir(backupDir,{recursive:true});
    for(const name of ["users.json"]){
      const source=path.join(this.dataDirectory,name);
      try{await fs.promises.copyFile(source,path.join(backupDir,name));}catch(error){if(error.code!=="ENOENT") throw error;}
    }
    const files=await fs.promises.readdir(this.dataDirectory).catch(()=>[]);
    for(const name of files.filter(value=>value.endsWith(".json")&&!value.startsWith("users"))){
      try{await fs.promises.copyFile(path.join(this.dataDirectory,name),path.join(backupDir,name));}catch(error){if(error.code!=="ENOENT") throw error;}
    }
    return backupDir;
  }

  async upsertManagedUser(record){
    if(!this.pool) return null;
    const id=crypto.randomUUID();
    const result=await this.pool.query(
      `INSERT INTO users(id,username,username_key,password_salt,password_hash,role,source,created_at)
       VALUES($1,$2,$3,$4,$5,'user','admin',$6)
       ON CONFLICT(username_key) DO UPDATE SET
         password_salt=EXCLUDED.password_salt,
         password_hash=EXCLUDED.password_hash,
         updated_at=now()
       RETURNING id,username,username_key,password_salt,password_hash,role,source,created_at`,
      [id,record.username,record.key,record.salt,record.hash,record.createdAt||nowIso()]
    );
    return result.rows[0]||null;
  }

  async listManagedUsers(){
    if(!this.pool) return [];
    const result=await this.pool.query(
      `SELECT id,username,username_key,password_salt,password_hash,role,source,created_at
       FROM users WHERE source='admin' AND active=true ORDER BY created_at ASC`
    );
    return result.rows;
  }

  async getManagedUser(accountKey){
    if(!this.pool) return null;
    const result=await this.pool.query(
      `SELECT id,username,username_key,password_salt,password_hash,role,source,created_at
       FROM users WHERE username_key=$1 AND source='admin' AND active=true`,
      [accountKey]
    );
    return result.rows[0]||null;
  }

  async deleteManagedUser(accountKey){
    if(!this.pool) return false;
    const client=await this.pool.connect();
    try{
      await client.query("BEGIN");
      await client.query("DELETE FROM sessions WHERE account_key=$1",[accountKey]);
      const result=await client.query(
        `UPDATE users SET active=false,updated_at=now()
         WHERE username_key=$1 AND source='admin'
         RETURNING id`,
        [accountKey]
      );
      await client.query("COMMIT");
      return result.rowCount>0;
    }catch(error){
      await client.query("ROLLBACK");
      throw error;
    }finally{client.release();}
  }

  async createSession(id,user){
    if(!this.pool) return true;
    let userRow=await this.pool.query(
      `SELECT id FROM users WHERE username_key=$1 AND active=true`,
      [user.accountKey]
    );
    let userId=userRow.rows[0]?.id;
    if(!userId){
      const inserted=await this.pool.query(
        `INSERT INTO users(id,username,username_key,role,source)
         VALUES($1,$2,$3,$4,'environment')
         ON CONFLICT(username_key) DO UPDATE SET active=true,updated_at=now()
         RETURNING id`,
        [crypto.randomUUID(),user.username,user.accountKey,user.role]
      );
      userId=inserted.rows[0].id;
    }
    await this.pool.query(
      `INSERT INTO sessions(id,user_id,username,account_key,role,expires_at)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(id) DO UPDATE SET expires_at=EXCLUDED.expires_at`,
      [id,userId,user.username,user.accountKey,user.role,new Date(Date.now()+8*60*60*1000)]
    );
    return true;
  }

  async getSession(id){
    if(!this.pool) return null;
    const result=await this.pool.query(
      `SELECT id,username,account_key,role,expires_at
       FROM sessions WHERE id=$1 AND expires_at>now()`,
      [id]
    );
    return result.rows[0] ? {
      expires:new Date(result.rows[0].expires_at).getTime(),
      username:result.rows[0].username,
      accountKey:result.rows[0].account_key,
      role:result.rows[0].role
    } : null;
  }

  async deleteSession(id){
    if(!this.pool) return;
    await this.pool.query(`DELETE FROM sessions WHERE id=$1`,[id]);
  }

  async readUserData(accountKey){
    if(!this.pool) return null;
    const result=await this.pool.query(
      `SELECT data FROM user_data WHERE account_key=$1`,
      [accountKey]
    );
    return result.rows[0]?.data||null;
  }

  async writeUserData(accountKey,data){
    if(!this.pool) return false;
    const client=await this.pool.connect();
    try{
      await client.query("BEGIN");
      let userResult=await client.query(
        `SELECT id FROM users WHERE username_key=$1`,
        [accountKey]
      );
      if(!userResult.rows.length){
        userResult=await client.query(
          `INSERT INTO users(id,username,username_key,role,source)
           VALUES($1,$2,$3,'user','environment')
           ON CONFLICT(username_key) DO UPDATE SET active=true,updated_at=now()
           RETURNING id`,
          [crypto.randomUUID(),accountKey,accountKey]
        );
      }
      await client.query(
        `INSERT INTO user_data(user_id,account_key,data,updated_at)
         VALUES($1,$2,$3::jsonb,now())
         ON CONFLICT(user_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()`,
        [userResult.rows[0].id,accountKey,JSON.stringify(data)]
      );
      await client.query("COMMIT");
      return true;
    }catch(error){
      await client.query("ROLLBACK");
      throw error;
    }finally{client.release();}
  }

  async health(){
    if(!this.pool) return {mode:"json",ok:true};
    await this.pool.query("SELECT 1");
    return {mode:"postgres",ok:true};
  }

  async close(){if(this.pool) await this.pool.end();}
}

module.exports={Store};
