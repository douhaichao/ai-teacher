import {fingerprint} from '../cloud/rights.mjs'

// Only exact registered question frames are supported. Do not store private stems or keys in the repository.
// Signs, parentheses, labels, exponents and the wording of the operation are bound to each frame.
const frames={
  'ad7cad257cb92ef66617f4a84e93314c3c3769be4de5c1cd466cc3d70851683e':['G4-M2','compare',2],
  '1cc1401ff72d13b0da8432d036e7f5021ff8b5f2fcd97101f872adaa292638c2':['G4-M2','order',3],
  'd890d85858da2be1213039742fa4ec7d346a08fe269d2674df2dca463fd48689':['G4-M2','short',2],
  '509702477d79a0a971f710e0773dfdcf5a98f9c398551a4b028efc55259c6d51':['G4-M2','fast',2],
  '96c51f6015c3cc2f15336378d77c793e954d287bd583c39c13da7f479763259e':['G4-M2','long',2],
  '00b2c17c62fe535576b279d0316f7b5b6fef6764a8623471ba74ddf83ae28c70':['G4-M2','rank',3],
  'f012b4d1f5f34dd9dae951c4717cfc3f4f58243527ec88e74ef64d8fcb8c151f':['G4-M3','sum',2],
  '64ed8f74a8d86e71981089ce27246290324a63b443de1874a2db9a6c96b922c7':['G4-M3','balance',2],
  '3cf1ae95f130e579a96f1e64b7df03e51e4581c4e1dca7c51bd002b6f6469d23':['G4-M3','distance',2],
  'e499d3d89499fc8c836d032ff8e4b158b2541e3143db48d1cac74366d91403e8':['G4-M3','price',2],
  '72a6b2c72b6c2d3bb447b44e0d0111be5fef36f4ac44d1ea3beb4801068aab75':['G4-M3','wall',2],
  'e99619e92b4306b1b11d58cba1c498bba9275452efab769b69344af36d6ea8c2':['G4-M3','weight',2],
  '3959e61b2e8c480d95d1311f41ef79f8fa5c7ade785618a93718dca3309c290c':['G4-M4','inside',3],
  '01840c7400920cdc42a51c18ee79d899ce04f1ec52172484467a747ebdfc162f':['G4-M4','priority',4],
  '5a0372ecdabaafa90557f0c5c9e12b8519b4fc6dfb7b8c71c7aed5514bc9c047':['G4-M4','product',3],
  '62b89d0617f5372523d5c694319b978e096933f456259a06544c843c18cf2392':['G4-M4','books',3],
  '7146f7aa68aa2539eff6d2e3955d647bbc0ed0595354e82d295e7df0fcc73c19':['G4-M4','nested',4],
  '020b42d4e23f7f59b11a528cdc29a9d93f2703cd8912c68eede93511ae504a24':['G4-M4','chain',3],
  '8a33ee0aafd4dc45bec0f9d440e9c626e472f09a234dc119aecbdef8f12e2b34':['G4-M5','total',3],
  'e140ae9b131a8a6e51e2e61cba870a86b1a025705d9a3c4616b3044da16d6524':['G4-M5','share',3],
  'bb03f6acdba182d60fe9ce96fd48713a20d7872b97458265b29931ad4694a7c4':['G4-M5','ride',3],
  'e454e337964d6e2864b91066b28695c54f4fb238bbed4b766f8ac1becb636e28':['G4-M5','garden',3],
  'c202ab208774b61cda0091861932b420e0abf430ad5b6247721c2a3abadd3c49':['G4-M5','rice',3],
  '307f935d8150fa68bcd59ba728a67b7d699192124f6b4180ded9ecf804cd2107':['G4-M5','ticket',3],
  '422df05ee5c9563b7893f2dbe5c1363d4a7452117699751209fc847085df9cb5':['G7-M2','across',2],
  'c7e34adea93f7fcae523f0f543c8837e196b05ae6f118a8d027dab87f1984c6f':['G7-M2','same',2],
  '362da49e1b9ef17801fc4130583000f47e41efaebbf081f664074412d3ba86e6':['G7-M2','steps',2],
  '913a3225d5887348550353bdb32a1485ed7b38ceee5290fd126d38b7c783daae':['G7-M2','tunnel',2],
  'b16f6aaa10ca912699f3b5f450e08211ac410f5b8dbfd962500fd7d097babc56':['G7-M2','left',2],
  '3901e945b926e9de2c7ef4ecf5614667ae29d5cf1084150e7d930fc0d340fa3c':['G7-M2','middle',2],
  'dcaeebc453c8ded2c4c137fb7c1e105485ba630015a19ddbd403dda40d661f52':['G7-M3','negative',2],
  '7f07caf6dab3f6686d8f256b45954cb99b0200ee6ea2be1f0c65b615ab4a2d2e':['G7-M3','change',2],
  '933a8690755a92bda13d71abe6e73606e71e56300854da829e40bfee51a76860':['G7-M3','debt',2],
  '6c25993ba4036f63e3771350b4043266e5875c82ae42b0d2d67a40762da35813':['G7-M3','height',2],
  'bd31427d62f99b1cca935ef8a619acc1a94ca8b013023aca7cd6a16bb5c1af65':['G7-M3','twice',3],
  '11492b43435d28f43e10b03e3f7174f8971f41d963b75f848e36745ccd12dbac':['G7-M3','score',2],
  '6231f89f865e1b4f0d29e469f5f4bb508ed2cc658ddc497174e6e51a40700d2e':['G7-M4','linear',3],
  '6c083ae92f9cb4938f0f48e2453e8870efa1c02f8832179a7a40abe0d898ca0d':['G7-M4','power',5],
  '372c3c264738f6fa3ca0313fde3f6c46d59292e8ba05c0f10c4bd0484107017f':['G7-M4','square',3],
  '8be44a50468fc34855773e810114145f724d84839f6e87f7e06bc8e2071fdb23':['G7-M4','double',3],
  '00d288750adf7191cfdb4f3121d2d1687213d30f95cee192340f442a54e4e0da':['G7-M4','constant',4],
  '7640f4c6571c701edf9d66ada32fd032c07c087e2b7bbbfca0f364eaaa5be7df':['G7-M4','order2',3],
  '1cb3b8f94d60dd707cba38c059d984bf06282ee83306d35edd653d517b59dbe7':['G7-M5','both',4],
  'f57d234ba10180bfa0823fab8f5f65a1413ca0d94d399937caddc4a43a2a7867':['G7-M5','check',3],
  '462515b817dccbb09089c6a46f2af6ca7e1d82f7d3bdf335b7cc2c8a0de12efa':['G7-M5','one',3],
  'f0b28aae4ed1f93612ffc7fc6b073eb2a98ac7a314e825720ad6080076d0b025':['G7-M5','rent',3],
  '81bf053f7ce177d757e843b50ac797f9895995a11d598f9bc5a4beed2c8ba63d':['G7-M5','expand',4],
  'e2028221976572f1416ddce4e1097a7f264d3b48108c0b45a0c79afc4406ecfa':['G7-M5','fraction',3],
}
const calculators={
  compare:Math.max,order:(...xs)=>xs.sort((a,b)=>a-b)[1],short:Math.min,fast:Math.min,long:Math.max,rank:Math.min,
  sum:(a,b)=>a+b,balance:(a,b)=>a-b,distance:(a,b)=>a+b,price:(a,b)=>a-b,wall:(a,b)=>a-b,weight:(a,b)=>a+b,
  inside:(a,b,c)=>a/(b+c),priority:(a,b,c,d)=>a-b*c+d,product:(a,b,c)=>(a-b)*c,books:(a,b,c)=>(a+b)/c,
  nested:(a,b,c,d)=>a-(b+c)/d,chain:(a,b,c)=>a/b*c,
  total:(a,b,c)=>a*b+c,share:(a,b,c)=>(a-b)/c,ride:(a,b,c)=>a*b-c,garden:(a,b,c)=>a*b+c,rice:(a,b,c)=>a-b*c,ticket:(a,b,c)=>a*b-c,
  across:(a,b)=>a+b,same:(a,b)=>a-b,steps:(a,b)=>Math.abs(a-b),tunnel:(a,b)=>a+b,left:(a,b)=>-a-b,middle:(a,b)=>(b-a)/2,
  negative:(a,b)=>b-a,change:(a,b)=>-a-b,debt:(a,b)=>a+b,height:(a,b)=>a+b,twice:(a,b,c)=>-a-b+c,score:(a,b)=>b-a,
  linear:(a,b,c)=>a-c,power:()=>2,square:(a,b,c)=>a+c,double:(a,b,c)=>a-b,constant:(a,b,c,d)=>b-d,order2:(a,b,c)=>a-c,
  both:(a,b,c,d)=>(d+b)/(a-c),check:(a,b,c)=>b-c/a,one:(a,b,c)=>(c-b)/a,rent:(a,b,c)=>(c-a)/b,
  expand:(a,b,c,d)=>(d+a*b)/(c-a),fraction:(a,b,c)=>a*(b+c)
}
export function appliedMath(prompt){
  const s=prompt.replaceAll('²','平方').normalize('NFKC').replaceAll('−','-').replace(/\s+/gu,'')
  if(s.includes('#'))return
  const numbers=/\d+(?:\.\d+)?/g
  const frame=frames[fingerprint(s.replace(numbers,'#'))]
  if(!frame)return
  const [topic,form,count]=frame,grade=Number(topic[1])
  const values=s.match(numbers)??[]
  const decimal=topic==='G4-M2'||topic==='G4-M3'
  const unexpected={manual:true,error:'applied_range'}
  if(values.length!==count||values.some(v=>!(decimal?/^\d{1,4}(?:\.\d{1,3})?$/:/^\d{1,4}$/).test(v)))return unexpected
  // Work in scaled integers so that a tenth and a hundredth always align exactly.
  const args=values.map(v=>decimal?Math.round(Number(v)*1000):Number(v))
  if(args.some(x=>x<=0)||topic==='G4-M2'&&new Set(args).size!==count)return unexpected
  const result=calculators[form](...args)
  if(!Number.isSafeInteger(result)||grade===4&&result<0||form==='same'&&result<=0||
    form==='chain'&&args[0]%args[1]!==0||form==='priority'&&args[0]<args[1]*args[2])return unexpected
  return {grade,topic,form,value:String(decimal?result/1000:result),integer:!decimal,unit:'',places:null,reduced:false,solver:'applied-1'}
}
