const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {Store}=require("../db-store");

test("JSON development store initializes and reports its mode",async()=>{
  const directory=await fs.promises.mkdtemp(path.join(os.tmpdir(),"catcha-store-"));
  const store=new Store({
    databaseUrl:undefined,
    root:directory,
    dataDirectory:path.join(directory,"data"),
    production:false
  });
  try{
    const initialized=await store.initialize();
    assert.equal(initialized.mode,"json");
    assert.equal(initialized.persistent,false);
    const health=await store.health();
    assert.equal(health.mode,"json");
    assert.equal(health.ok,true);
  }finally{
    await fs.promises.rm(directory,{recursive:true,force:true});
  }
});

test("PostgreSQL persistence is required in production",async()=>{
  const store=new Store({
    databaseUrl:undefined,
    root:os.tmpdir(),
    dataDirectory:path.join(os.tmpdir(),"catcha-production-test"),
    production:true
  });
  await assert.rejects(
    ()=>store.initialize(),
    /DATABASE_URL is required in production/
  );
});
