const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {Store}=require("../db-store");

async function main(){
  if(!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const root=path.resolve(__dirname,"..");
  const dataDirectory=path.resolve(process.env.CATCHA_DATA_DIR||path.join(root,"data"));
  const store=new Store({
    databaseUrl:process.env.DATABASE_URL,
    migrationDatabaseUrl:process.env.DATABASE_URL_UNPOOLED,
    root,
    dataDirectory,
    production:process.env.NODE_ENV==="production"
  });
  await store.initialize();
  const backup=await store.backupJsonBeforeMigration();
  console.log(`Backup JSON: ${backup||"not created"}`);

  const usersFile=path.join(dataDirectory,"users.json");
  try{
    const stored=JSON.parse(await fs.promises.readFile(usersFile,"utf8"));
    if(stored?.version===1&&Array.isArray(stored.users)){
      for(const record of stored.users){
        const username=String(record.username||"").trim();
        if(!username||!record.salt||!record.hash) continue;
        await store.upsertManagedUser({
          username,
          key:username.toLocaleLowerCase("en-US"),
          salt:record.salt,
          hash:record.hash,
          createdAt:record.createdAt
        });
        const accountKey=username.toLocaleLowerCase("en-US");
        const filename=crypto.createHash("sha256").update(accountKey).digest("hex")+ ".json";
        try{
          const data=JSON.parse(await fs.promises.readFile(path.join(dataDirectory,filename),"utf8"));
          await store.writeUserData(accountKey,data);
        }catch(error){
          if(error.code!=="ENOENT") throw error;
        }
      }
    }
  }catch(error){
    if(error.code!=="ENOENT") throw error;
  }
  await store.close();
  console.log("Migration completed.");
}

main().catch(error=>{
  console.error(error.message||error);
  process.exitCode=1;
});
