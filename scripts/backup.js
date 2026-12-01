const path=require("node:path");
const {Store}=require("../db-store");

async function main(){
  const root=path.resolve(__dirname,"..");
  const dataDirectory=path.resolve(process.env.CATCHA_DATA_DIR||path.join(root,"data"));
  if(!process.env.DATABASE_URL){
    throw new Error("DATABASE_URL is required for PostgreSQL backup coordination.");
  }
  const store=new Store({
    databaseUrl:process.env.DATABASE_URL,
    migrationDatabaseUrl:process.env.DATABASE_URL_UNPOOLED,
    root,
    dataDirectory,
    production:process.env.NODE_ENV==="production"
  });
  await store.initialize();
  const backup=await store.backupJsonBeforeMigration();
  console.log(`JSON backup created: ${backup}`);
  await store.close();
}

main().catch(error=>{
  console.error(error.message||error);
  process.exitCode=1;
});
