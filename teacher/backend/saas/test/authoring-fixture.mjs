// Original synthetic fixtures for offline acceptance only. They never enter a release or model request.
import {randomUUID} from 'node:crypto'
import {fixtureProvider} from '../authoring/provider.mjs'
import {saveNeeds} from '../authoring/gaps.mjs'
import {roles} from '../study/release.mjs'
import {readingForms} from '../authoring/reading.mjs'
import {sentences} from '../quality/reading.mjs'

const passages={
 'G4-C1':[
 ['放学时雨还没停，同桌正用书包挡雨。宁宁把伞往同桌那边移了移，自己的袖子却湿了。','宁宁为什么挪动雨伞？','想让同桌少淋雨','想试试伞有多重','袖子湿了，宁宁仍把伞向同桌倾斜，可见更关心对方。'],
 ['巢里的小鸟忽然叫了起来。安安把伸向树枝的手收回来，招呼大家绕过这棵树。','安安带大家绕路最可能出于什么考虑？','避免打扰鸟巢','找一条更近的路','收手和绕路都发生在鸟叫之后。'],
 ['风从窗户钻进教室，桌上的剪纸飘起一角。小凡找来两本厚书，轻轻压住剪纸的两边。','小凡用书压住剪纸的用意是什么？','防止剪纸被吹走','准备背诵课文','书放在易被吹动的纸边，动作与风有关。'],
 ['楼道里，两列同学正面对面走来。值日生退到墙边，示意本班先停一停，等另一列通过。','值日生示意大家停下是为了什么？','让两列同学有序通过','让大家观看墙报','等待另一列通过体现了主动让行。'],
 ['洗完画笔，水龙头还在滴水。小树回头拧紧开关，听不到滴水声才离开。','从小树离开前的动作可以推断什么？','想避免浪费水','还要再洗一次画笔','已经洗完，却特地返回关紧水龙头。'],
 ['台上的同伴忘了下一句，手紧紧攥着衣角。乐乐没有抢着说下去，只把提示卡转向同伴。','乐乐只转动提示卡，最可能希望同伴怎样做？','得到提醒后自己说完','把发言交给乐乐','转卡提供线索，没有替同伴完成发言。']
 ],
 'G7-C1':[
 ['两盆同种幼苗同时移栽，甲盆放在窗边，乙盆放在墙角。甲盆长得更快，但两盆每天的浇水量也不同。','能否断定甲盆长得快只因光照充足？','不能，浇水量也有差别','能，幼苗品种相同就够了','光照和水量同时变化，不能分离两者影响。'],
 ['公园换了指示牌，三月周末的访客比二月多。同期天气转暖，园内的玉兰也陆续开放。','对访客增长原因最严谨的表述是哪一项？','季节变化也可能影响访客量','新指示牌一定带来了所有新增访客','季节与指示牌一起变化，尚不能锁定原因。'],
 ['班刊在读书社征集阅读习惯问卷，回收的问卷多数选择纸质书。答卷人全部是读书社成员。','根据调查，哪个结论有充足证据？','结果能描述这批答卷人的偏好','全校学生都更喜欢纸质书','调查没有覆盖社团之外的学生。'],
 ['车站先更换了候车椅，随后一个月投诉减少了。记录表显示换椅在五月，投诉量在六月下降，没有其他信息。','现有记录能直接证明什么？','更换座椅在投诉减少之前','换椅是投诉减少的唯一原因','时间先后不能单独证明因果。'],
 ['暑假里，泳池门票与遮阳帽销量常常同时上升。最热的几天，这两项销量都达到峰值。','哪种解释值得进一步验证？','高温可能同时影响两项销量','买遮阳帽必然导致人们去游泳','共同的天气条件可作备选解释，仍需验证。'],
 ['图书馆延长开放时间后，晚间借阅量增加。新书展也恰好在晚间举办。','要核实延长开放时间的作用，还需要考虑什么？','新书展是否吸引了额外读者','借阅量增加已经排除其他解释','展览也是吸引读者的可能因素。']
 ],
 'G4-E1':[
 ['The pencil box is on the desk. The blue ruler is in the pencil box.','Where is the blue ruler?','In the pencil box','Under the desk','第二句用 in 指明尺子在文具盒里。'],
 ['The ball is by the gate. A red cap is under the bench.','What is under the bench?','A red cap','The ball','第二句的主语是红帽子，球在门旁。'],
 ['A cup is near the sink. The spoons are in a yellow bowl.','Where can I find the spoons?','In a yellow bowl','Near the sink','先找 spoons，再读后面的地点。'],
 ['A map is on the wall. The storybooks are next to the window.','What is next to the window?','The storybooks','A map','地图在墙上，故事书靠窗。'],
 ['I put my coat on the chair. My ticket is in the front pocket of my bag.','Which pocket holds the ticket?','The front pocket of the bag','The coat pocket','第二句把车票与背包前袋对应起来。'],
 ['Our basket is on the grass. The apples are inside the basket.','Where are the apples?','Inside the basket','On a plate','篮子在草地上，苹果在篮子里面。']
 ],
 'G7-E1':[
 ['Chess club usually meets in Room Five. This week we will meet in the library instead.','Where will chess club meet this week?','In the library','In Room Five','本周地点由第二句给出，第一句只说明惯例。'],
 ['The school bus normally stops at the bank. Today it stops outside the museum because of road work.','Where should you wait for the school bus today?','Outside the museum','At the bank','Today 标记临时站点。'],
 ['We usually play tennis outdoors. Today we will use the gym because of the rain.','Which place is planned for tennis today?','The gym','The outdoor court','雨天改用体育馆，不能直接选平时的地点。'],
 ['The science room normally opens at nine. This week it opens at ten for repairs.','When does the science room open this week?','At ten','At nine','修理期间的开放时间在第二句。'],
 ['Our group usually walks by the river on Saturdays. This week we will visit the art centre.','What will the group do this week?','Visit the art centre','Walk by the river','第二句给出这周的变更。'],
 ['Lunch usually arrives at noon. Today the driver will bring it at half past twelve.','What time will lunch arrive today?','At half past twelve','At noon','今天送餐的时间比平常推迟了半小时。']
 ]
}
const exclusions={
  'G4-C1':[
    ['试重量可以提一提伞，不必把伞移到同桌头上。','同桌正用书包挡雨，文中没有比赛的线索。'],
    ['文中没提抄近路，安安是在听到鸟叫后才决定绕路的。','安安把手收回了，和伸手去摘树叶恰好相反。'],
    ['书放在剪纸的两边，文中没有翻书或朗读的动作。','书压在纸上面，无法用纸把书藏起来。'],
    ['停下后等的是另一列同学通过，文中没有人看墙报。','同学们已经到了楼道里，值日生的动作是在安排通行。'],
    ['小树拧紧开关停止水流，没有再用水洗笔。','第一句写着刚洗完画笔，说明他带了画笔。'],
    ['如果要接替同伴，乐乐会自己说下去。','把卡片转给同伴，说明还在帮助同伴继续发言。']
  ],
  'G7-C1':[
    ['同品种只控制了一个条件，不能排除浇水量的影响。','水量不同也不能证明水量是唯一因素，光照同样不同。'],
    ['花开和天气转暖同时发生，无法将增长全归于指示牌。','没有单独比较花开前后的客流，不能断言毫无影响。'],
    ['社团成员的偏好未必代表全校学生。','问卷讨论阅读方式，没有调查书价。'],
    ['日期记录能排出先后，不能排除其他改进措施。','投诉减少不等于所有乘客都喜欢新椅子。'],
    ['销量同涨不能证明买帽子会让人去游泳。','原文明确写了两项销量都有同时上升的现象。'],
    ['同期有晚间新书展，尚未排除展览吸引读者的作用。','未分离两种因素，既不能肯定也不能否定延时的影响。']
  ],
  'G4-E1':[
    ['on the desk 修饰文具盒，文中也没有说尺子在桌子下面。','两句话只提到了桌子和文具盒，没有抽屉。'],
    ['球在门边，by the gate 和 under the bench 是两个地点。','原文有球和红帽子，没有蓝外套。'],
    ['near the sink 是杯子的位置，问题问的是 spoons。','原文没有门，勺子的位置由 in a yellow bowl 给出。'],
    ['只知道地图挂在墙上，没有证据说明地图就在窗边。','窗边的物品是复数 storybooks，没有提到桌子。'],
    ['第一句只说外套在椅子上，没有说票在外套口袋里。','front 是正面，side 是侧面，原文用的是 front。'],
    ['苹果在篮子里，文中没有说放在盘子上。','原文把篮子放在草地上，没有提到汽车。']
  ],
  'G7-E1':[
    ['usually 说明五号教室是平时的地点，本周有变化。','原文只比较教室与图书馆，没有礼堂。'],
    ['银行是 normally 对应的常规站点，今天因修路临时改站。','校车的名称不能证明停在校门口。'],
    ['室外是平时打球的地点，今天下雨需要换场地。','原文说 gym，没有游泳池的信息。'],
    ['九点是 normally 对应的时间，本周维修延后。','原文只给出 nine 和 ten，没有 eleven。'],
    ['河边散步是一般周六的活动，题目限定 this week。','art centre 是艺术中心，原文没有看电影的安排。'],
    ['noon 是平时的十二点整，今天送餐有变化。','half past twelve 是十二点半，距离一点还有半小时。']
  ]
}
export const fixtureRate=(changes={})=>({model:'offline-fixture',verified:true,starts:0,expires:4102444800000,
  inputCap:4096,outputCap:1024,inputPrice:3,outputPrice:9,fixed:0,daily:10000000,pendingLimit:4,...changes})

export function fixtureContent(payload){
  const p=JSON.parse(payload.messages[1].content)
  if(p.subject==='数学')return p.grade===4?
    {situation:'把一整块巧克力想成许多大小相同的小格。',hint:'先用手指指出表示份数的那个数位。'}:
    {situation:'把海平面看成一条水平线。',hint:'先分别画出两段到水平线的距离。'}
  const topic='G'+p.grade+'-'+(p.subject==='语文'?'C':'E')+'1'
  const index=readingForms[topic].indexOf(p.theme)
  const [passage,prompt,right,wrong,reason]=passages[topic][index],answerIndex=(index+p.grade)%3
  const lines=sentences(passage)
  const options=[wrong,p.subject==='英语'?['In a drawer','A blue coat','Behind the door','A table','The side pocket','In the car',
    'In the hall','At the school gate','The swimming pool','At eleven','Watch a film','At one'][(p.grade===4?0:6)+index]:
    ['准备和大家比赛','想摘下一片叶子','想把书藏起来','打算提前下课','忘记带画笔了','想让同伴离开讲台',
     '浇水量肯定是唯一因素','玉兰开放完全没有影响','书本的价格决定阅读习惯','所有候车人都喜欢新椅子','两项销量从来没有联系','延时一定不会影响借阅量'][(p.grade===4?0:6)+index]]
  const evidence=exclusions[topic][index].map(basis=>({verdict:'exclude',basis}))
  options.splice(answerIndex,0,right)
  evidence.splice(answerIndex,0,{verdict:'support',basis:reason})
  return {passage,prompt,options,answer:'ABC'[answerIndex],sentence:2,quote:lines[1],reason,evidence,
    alternatives:[right,reason],rubric:'选择有原文依据的解释，能用自己的话指出证据。',hint:{
      'G4-C1':'把关键动作和前一件事连起来想。','G7-C1':'哪些是直接观察，哪些还要进一步验证？',
      'G4-E1':'先圈出要找的物品或地点，再读对应的完整句子。','G7-E1':'题目问的是惯例，还是这一次的安排？'
    }[topic]}
}
export function fixtureReply(payload,change=v=>v){
  return {id:'fixture-'+randomUUID(),usage:{prompt_tokens:300,completion_tokens:400},
    choices:[{finish_reason:'stop',message:{content:JSON.stringify(change(fixtureContent(payload)))}}]}
}
export const mockProvider=()=>fixtureProvider(async payload=>fixtureReply(payload))
export function requests(topic,changes={}){
  const math=topic[3]==='M',subject=math?'数学':topic[3]==='E'?'英语':'语文'
  return ['diagnostic','example','transfer',math?'review':'manualReview'].map(purpose=>({
    topic,domain:'lab',window:'w1',form:'any',revision:1,difficulty:2,subject,purpose,
    learned:true,authorized:true,canAuthor:true,mapped:true,curriculumFloor:true,
    required:['diagnostic','review','manualReview'].includes(purpose)?2:1,bound:0,free:0,...changes}))
}
export async function prepareBatch(db,desk,rows){
  const {domain,window}=rows[0]
  const keys=(await saveNeeds(db,domain,window,rows)).map(n=>n.key)
  const view=await desk.preview(keys)
  const request={keys,request:randomUUID(),token:view.token,ceiling:view.spec.ceiling}
  return {keys,view,request}
}
export async function collect(db,id){
  const rows=await db.tx(q=>q.all('SELECT body FROM editorial.candidate WHERE batch=$1 ORDER BY slot',id))
  return rows.map(r=>r.body).sort((a,b)=>roles.indexOf(a.item.role)-roles.indexOf(b.item.role))
}
