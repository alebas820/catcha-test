const fs=require("node:fs");
const path=require("node:path");

for(const name of [".env.local",".env"]){
  const file=path.resolve(__dirname,"..",name);
  if(fs.existsSync(file)){
    process.loadEnvFile(file);
    break;
  }
}
