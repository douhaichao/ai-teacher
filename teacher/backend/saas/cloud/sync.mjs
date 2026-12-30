import {config,storage,diagnostic,valid} from './settings.mjs'
import {build,stats} from './catalogue.mjs'
import {upload,allowPrivateBucket,retrieve} from './objects.mjs'
const report=o=>console.log(JSON.stringify(o))
try{
 const home=process.env.FAMILY_PAPERS
 valid(home,'MissingPrivateLibrary')
 const {bundle,assets,version}=await build(home)
 const count=stats(bundle)
 report({version,...count,objects:assets.size,bytes:Array.from(assets.values()).reduce((n,x)=>n+x.file.size,0)})
 if(process.argv.includes('--upload')){
   valid(process.argv.includes('--version='+version),'CheckVersionFirst')
   const c=config(),client=storage(c)
   await allowPrivateBucket(client,c.oss.bucket)
   await upload(client,assets,report)
   for(const type of ['paper','book']){
     const sample=bundle.materials.filter(x=>x.type===type&&x.text).sort((a,b)=>a.pdf.size-b.pdf.size)[0]
     if(sample){await retrieve(client,sample.pdf);await retrieve(client,sample.text)}
   }
   report({verified:true,version})
 }
}catch(e){report({error:diagnostic(e),status:Number(e.status)||0});process.exitCode=1}
