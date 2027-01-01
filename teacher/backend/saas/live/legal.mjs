import {readSQL} from '../../../sql.mjs'
import {hash} from '../db.mjs'
import {check} from '../validation.mjs'
import {legalVersion} from '../catalog.mjs'

// Public learning service only. All markup comes from these reviewed, versioned constants.
import {current} from './deployment.mjs'
const operator=current.operator||'本机部署者'
const email=current.email
const contact=email?'<a href="mailto:'+email+'">'+email+'</a>':'部署管理员（未配置公开邮箱）'
const rights=`可发邮件至 ${contact}，注明“学习号隐私请求”或“学习号服务咨询”，提供账号昵称、希望办理的事项和可回复的方式。我们会先核验本人或监护关系，按适用规定处理并回复。请勿在邮件中发送密码、API Key、完整证件照片或未经遮盖的试卷。`
const terms={
 title:'用户协议',summary:'这是由我们运营的联网学习服务。注册免费，使用 AI 可选择自带 API Key 或购买官方套餐。注册不会自动扣款。',
 parts:[
 ['服务与运营方',`AI家教由${operator}（下称“我们”）运营。您通过 <a href="/">${current.origin.slice(8)||'本机站点'}</a> 访问本服务。账号、权益和模型转发由远程服务器提供。旧版学习桌的个人学习资料保存在当前设备，新工作台的会话和文件保存在部署服务器。即使通过安装版连接本站，也需要联网使用这些功能。具体可用功能以您当前使用的版本为准。`,
 '本协议适用于连接本站的服务。第三方独立部署并自行运营的实例由相应运营者负责。即使基础软件免费提供，连接本站产生的账号与学习数据仍按本站<a href="/privacy">《隐私协议》</a>处理。'],
 ['账号和未成年人', '新注册的个人学习号统一使用孩子的学习档案。请监护人办理注册、信息确认和付费，先选用不含真实姓名的账号。不满十四周岁儿童还适用<a href="/children">《儿童个人信息保护规则》</a>，请监护人单独确认。',
 '请使用昵称，采用独立密码。同一账号的对话、进度和错题相互关联，建议每名学习者使用独立账号。请妥善保管设备、账号和密钥，发现异常尽快联系我们。原家庭账号可按已开通的权益继续使用。'],
 ['AI 辅导和学习资料','您可以提出问题、提交做过的作业、查看识别和批改结果、生成练习并复习错题。系统会结合年级、教学时间和学习表现调整建议。日历推断仅供参考，不代表学校的考试安排。',
 '<strong>AI 生成的答案、解析和批改可能不准确。</strong>请核对原题、题图、计算过程及教材。可以提出异议、要求复核或调整练习范围。请独立思考，勿用于正在进行的考试作弊。本服务不承诺分数、排名或升学结果。'],
 ['免费使用与两种计费方式','基础注册免费。工作台支持个人 Key，密钥在模型网关的当前登录会话中暂存，退出后清除，服务重启后需重新填写。模型费用由所选服务商收取。使用官方豆包须有有效权益。以下关于浏览器保存 Key 的说明仅适用于旧版学习桌。',
 '旧版学习桌自带方舟 API Key 时本站免收该模式套餐费。验证密钥和实际调用可能产生方舟费用，由您与方舟按适用约定结算。您验证并保存的个人密钥仅在本机当前浏览器加密保存，退出登录后仍保留，同一学习号再次登录时可继续使用。验证和调用时由本站临时转发。请使用专用密钥，在方舟设置可承受的消费限制。',
 '<strong>官方套餐按学习号购买。试用和月卡有效期均为 30 天，年卡为 365 天，分 12 期恢复额度。试用仅限从未付费的学习号购买一次。价格、试用额度比例和在售套餐以购买页展示为准。不自动续费。</strong>购买的是有额度的在线 AI 服务，平台密钥不交付用户。下单前请核对商品、金额、周期、额度和生效时间。新版注册不创建订单，选择开通后才会下单。以服务端核实支付成功并开通的权益为准。历史套餐按原订单履行。',
 'AI 服务受当日和周期额度、并发及安全限制。日额度按北京时间跨日恢复，周期额度用完须等待下一已开通周期。余额和到期时间请见“服务设置”。切换到自带 Key 不暂停原套餐。个人 Key 失败不会自动改用官方余额。已发送的请求仍可能产生费用。'],
 ['订单、退款与服务异常',`遇到重复付款、扣款后未开通、服务无法提供或监护人对未成年人消费有异议，请发邮件至 ${contact}，说明订单号、付款时间和问题。请遮盖非必要支付信息。我们核对后补开权益、纠正账单或依法退款。对重复收取的款项退还重复部分，因我们原因无法继续履约的，依法处理未履行部分及相应责任。应退款项优先按原支付路径退还，无法原路退回的与您核实其他方式。自带 Key 产生的第三方账单可向方舟申请核对，我们配合查明本站调用。`],
 ['上传内容与知识产权','请仅提交您有权用于学习的内容，上传前去除无关人员的信息。您及其他权利人对原材料享有的权利不因上传而转移。您允许我们在提供识别、辅导、保存、复习和技术支持所需的范围内处理材料。',
 '<strong>注册或拍题不等于同意公开试题、供其他用户练习或训练模型。</strong>如未来开放贡献，将另行说明用途、范围、期限与撤回方式，完成必要授权及权利审核。发现侵权可向我们提交材料说明和权属依据。'],
 ['使用边界与处理','请勿非法获取他人数据、绕过额度、冒用支付凭据、批量滥用模型或上传违法有害内容。为控制异常消耗或保护账号，我们可对相关操作限速、暂停或要求核实。您可以通过客服渠道申请复核。依约承担各自责任，本协议不排除您依法享有的消费者权利。'],
 ['变更、退出与争议','服务或价格调整将提前以适当方式告知，既有订单权益按约定履行。重大协议变化会显著提示，依法需要重新同意时将另行征求。您可以停止使用、退出登录或通过受理邮箱申请注销。个人学习号提交注销申请后暂停新购买和在线 AI，核验通过并处理完剩余权益后需再次确认，确认前可撤销。已购买服务的计时不因提交申请自动暂停，可就未履行部分联系客服。注销前请先保存所需资料并核对未完成订单。',
 '适用中华人民共和国法律。争议可先协商，也可依法投诉、申请调解或向有管辖权的人民法院起诉。',rights]
 ]}
const privacy={
 title:'隐私协议',summary:'新工作台在部署服务器保存会话和文件，旧版学习桌在当前设备保存学习资料。联网答疑仍需要把本次必要内容发给模型服务商。',
 parts:[
 ['运营者和服务端',`${operator}运营 ${current.origin.slice(8)||'本机站点'}。注册、登录、购买、核验权益及模型转发需要联网。安装在本机也不代表模型离线运行。`],
 ['推广效果统计','为比较官网渠道，我们在浏览器内保存来源类别（最长 30 天）和每天更换的随机访问标识。服务器用当天的摘要去重，次日定时清除摘要。下载统计仅记录日期、渠道与传输大小。注册时仅关联来源类别和当日是否首次转化，结合已有收款与到期记录汇总付费及续费率，注销时解除来源关联。统计不采集学习内容、完整来源网址或设备指纹。开启浏览器的 Do Not Track 或全局隐私控制可停用来源跟踪。'],
 ['工作台的数据处理','部署方在服务器按账号保存工作台的会话、文件和设置，记录登录时间、模型用量与订阅权益。选择个人 Key 时，网关在内存中临时持有密钥，调用时向所选模型服务商发送必要的输入与上下文。官方服务使用火山方舟。请勿把密钥写入对话、附件或反馈。',
 '下文有关本机保存、图片识别、问答轮数和浏览器密钥的说明适用于旧版学习桌。'],
 ['旧版学习桌在本机保存哪些内容','监护人在本机选择省、市、区县和年级，昵称、学校选填。档案、草稿、对话和回复、确认发送的题图选区或文字、识别结果、作答和错题、练习进度、学习记忆及奖励保存在当前设备。录音跟读仅供本机回放。不会自动跨设备同步。',
 '默认使用浏览器本地存储。支持选择目录时可以保存到自己指定的文件夹。文件和导出备份可直接阅读，其他能访问文件的人也能查看。避免选择共享或云同步目录。切换文件夹不会替您删除旧副本。清除浏览器数据、无痕浏览结束、删除文件或设备损坏可能导致资料无法恢复，建议及时导出。'],
 ['账号、权益与运营管理后台','服务端保留登录名、加盐密码验证值、登录会话和协议确认记录。超管可按账号查询和赠送权益。订单、交易流水、支付状态、开通与到期时间、赠送历史和用量计数用于验证权益、对账、限制并发和防止滥用。服务会短暂使用网络地址限制请求频率。使用必要的登录 Cookie，选择记住账号时浏览器保留登录名，外观偏好保存在本机。运营后台无法从新版服务读取本机学习档案。'],
 ['在线辅导和图片识别','开启后，点击发送、确认生成、选择教学指令等操作会将本次问题、年级、学期进度提示、学习目标和必要的上下文交给本站临时转发。连续问答使用最近至多三轮的片段，长文可保留原文片段。出题可使用薄弱知识点，验题会再次发送候选题。地区可在设备上转成教学进度标记。姓名、学校和区县字段不会自动提交。请不要在问题中主动填写个人资料。',
 '可在个人中心单独开启每日自动出卷。开启后每天首次进入学习对话时，设备会按年级、进度和考点请求生成和验证习题，使用当前模型额度，可随时关闭。视频仅在本机抽帧，确认后只发送选中的画面，不上传原视频或声音。开启拍题后，请先遮住姓名、学校、考号、面部等无关信息。仅在预览并确认后发送选区或文字。新版服务端不把这些学习内容、图片和回复保存到业务数据库、题库或应用日志。本站不因注册或拍题取得将材料公开、出售、共享给其他学生或训练模型的授权。'],
 ['参与处理的服务方','北京火山引擎科技有限公司的火山方舟（豆包）提供联网推理、识别和讲解。服务商的处理与保留规则请见<a href="https://www.volcengine.com/" rel="noreferrer noopener" target="_blank">火山引擎</a>的服务和隐私说明。本站不承诺第三方零留存。个人 API Key 经本站临时转发用于验证和调用，验证仅发送简短测试消息。本站不把个人 Key 保存到服务器或学习备份。选择验证并保存后，密钥按学习号加密保存在当前浏览器中，刷新、关闭页面和退出登录后仍保留，不跨设备同步。可在个人中心更换或删除。清除本站数据会移除本机配置，删除本机密钥不会撤销方舟端密钥。请勿在共享设备保存，必要时请在方舟撤销。',
 '扫码支付通过 '+(current.pin||'已配置的支付服务')+'、虎皮椒和实际支付渠道处理订单标识、商品、金额、支付状态及流水，不向支付渠道发送学习资料。'],
 ['旧资料和保留期限','切换前已有的云端学习记录先只读保留，可验证密码后在学习中心下载存档。旧版已保存的密钥不会随档案导出，也不会默认为新版启用。原备份随备份策略轮换。账号和权益保留至服务结束，必要的交易、争议处理和安全记录按适用期限保留。'],
 ['管理和删除',`在学习中心修改、导出或清除本机学习资料，可以关闭在线辅导和拍题。清除本机资料不会注销账号、终止套餐或自动删除其他设备和历史备份。旧版查阅、更正、删除、限制处理、撤回授权、账号注销和申诉可联系运营方。${rights}`],
 ['儿童保护','请由监护人办理注册、决定是否开启联网功能并保管设备及备份。请阅读<a href="/children">儿童个人信息保护规则</a>。发生信息安全事件我们会采取补救措施并按要求通知。重要变更会另行提示。']
 ]}
const children={
 title:'儿童个人信息保护规则',summary:'请监护人先了解本地保存与在线辅导的区别，再决定孩子使用哪些功能。',
 parts:[
 ['监护人选择','请为孩子使用不含真实姓名的登录名。档案仅在本机填写，昵称和学校可以留空。注册不自动开通拍题。选择在线辅导和拍题前请阅读<a href="/privacy">隐私协议</a>。'],
 ['学习和转发','孩子的资料保存在设备上。在线答疑需要把本次问题和必要的上下文经本站转发给火山方舟。拍题先检查选区，遮盖姓名、学校、考号和人脸。请监护人核对生成结果。'],
 ['您的权利',`监护人可以在学习中心关闭发送功能，导出或清除本机学习资料。请妥善保管可阅读的备份。旧资料删除、监护核验和投诉请联系运营方。${rights}`]
 ]}
const docs={'/terms':terms,'/privacy':privacy,'/children':children}
const snapshot=JSON.stringify(docs)
const digest=hash(snapshot)
export function legalPage(path){
  if(!Object.hasOwn(docs,path))return
  const d=docs[path]
  const date=legalVersion.slice(0,10)
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${d.title} · 知伴-AI私教</title>
<link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/legal.css"></head>
<body><header><a class="brand" href="/"><img src="/mark.svg" alt="" width="31" height="31">知伴-AI私教</a><a href="/">返回学习首页</a></header>
<main><nav aria-label="服务规则">${Object.entries(docs).map(([key,x])=>`<a href="${key}" ${key===path?'aria-current="page"':''}>${x.title}</a>`).join('')}</nav>
<article><h1>${d.title}</h1><div class="meta">生效日期　<time datetime="${date}">${date}</time>　 ·　版本 ${legalVersion}</div>
<p class="summary">${d.summary}</p>
<details><summary>快速查找</summary><ol>${d.parts.map(([name],i)=>`<li><a href="#part-${i+1}">${name}</a></li>`).join('')}</ol></details>
${d.parts.map(([name,...paras],i)=>`<section id="part-${i+1}"><h2>${i+1}. ${name}</h2>${paras.map(t=>`<p>${t}</p>`).join('')}</section>`).join('')}</article>
<footer><span>${operator}</span>${contact}<a href="#">回到顶部 ↑</a></footer></main></body></html>`
}
export async function registrationPolicy(db,solo=true){
  await db.tx(async q=>{
    await q.exec(await readSQL('postgresql/live/01-legal.sql'))
    await q.run('INSERT INTO learning_legal_editions VALUES($1,$2,$3) ON CONFLICT DO NOTHING',legalVersion,digest,snapshot)
    const row=await q.one('SELECT digest,content FROM learning_legal_editions WHERE edition=$1',legalVersion)
    if(row.digest!==digest||row.content!==snapshot)throw Error('Policy text changed without a new version')
  })
  return function accept(action,b){
    if(!['register','join','createChild'].includes(action))return
    check(b.legalVersion===legalVersion,409,'协议版本已更新，请刷新页面并重新阅读确认。')
    check(b.termsConsent===true&&b.privacyConsent===true,422,'请阅读并同意用户协议和隐私协议。')
    // No assertion of age, guardianship, model or photo consent at sign-up.
    // The separate, versioned enrollment row is written in the account transaction.
    if(action==='register'&&solo&&b.simple===true)return
    const guardian=b.declaredAs==='guardian'
    check(guardian||action==='register'&&b.declaredAs==='self',422,'请由成年人确认开通身份。')
    check(guardian?b.childConsent===true:b.childConsent===false,422,'请核对监护人身份和儿童个人信息保护规则。')
    check(b.consent===true,422,'请由本人或监护人确认。')
    const model=solo&&action==='register'
    if(model)check(b.photoConsent===true,422,'请确认 AI 辅导所需的信息处理。')
    return async(q,actor,now)=>{
      await q.run(`INSERT INTO learning_legal_receipts
        (actor,edition,channel,declared_as,terms,privacy,child_data,model_processing,confirmed_at)
        VALUES($1,$2,$3,$4,true,true,$5,$6,$7)`,actor,legalVersion,action,b.declaredAs,guardian,model,now)
    }
  }
}
