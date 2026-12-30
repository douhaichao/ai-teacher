import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
export async function uploadSample(f,prompt){
  const python=process.env.FAMILY_PDF_PYTHON??'python'
  const pdf=spawnSync(python,['-I','-c',`import pymupdf as pdf,sys
d=pdf.open()
p=d.new_page()
p.insert_text((30,65),sys.stdin.buffer.read().decode('utf8'),fontname='china-s')
p.insert_text((30,130),'如图，须核对图表',fontname='china-s')
p=d.new_page()
p.insert_text((30,80),'参考答案及解析',fontname='china-s')
p.insert_text((30,110),'Teacher material',fontname='helv')
sys.stdout.buffer.write(d.tobytes())`],{input:Buffer.from(prompt),windowsHide:true})
  assert.equal(pdf.status,0,pdf.stderr?.toString())
  return f.parent.send('lessonUpload',{title:'模拟资料.pdf',data:pdf.stdout.toString('base64')})
}
