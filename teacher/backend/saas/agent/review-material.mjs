// Editorially authored transfer items, independent of the original photo.
// Keys and explanations land on the client only after submission.
export const extraPoints={
  third:['english','一般现在时 · 第三人称单数','','先找主语，再看描述的是习惯还是正在发生的事。'],
  past:['english','一般过去时 · 动词变化','','找过去的时间标记，注意助动词后的动词形式。'],
  doing:['english','现在进行时 · be 加动词 ing','','先让 be 和主语一致，再检查动词形式。'],
  there:['english','There be 句型','','看 be 后面最靠近它的名词是单数还是复数。'],
  ask:['english','一般疑问句 · 助动词与语序','','看句中有没有 be，再判断是否需要 do、does 或 did。'],
  compareEn:['english','形容词比较级','','先圈出两个比较对象，再看形容词是否需要变形。'],
  evidenceZh:['chinese','阅读理解 · 找原文依据','','想想哪处行为或细节能直接证明题目里的判断。'],
  mainZh:['chinese','阅读理解 · 概括主旨','','把开头的处境、文中的转折和结尾的变化连起来看。'],
  writeZh:['chinese','作文 · 用细节表现人物和情感','','找一个能看见的动作或听见的声音，让读者自己体会。']
}
const items=[]
function choices(point,rows){
  const [skill,title,,hint]=extraPoints[point]
  if(rows.length!==7)throw Error(point)
  rows.forEach(([stem,right,wrong,other,why],i)=>{
    const pos=(i*2+point.length)%3,options=[wrong,other]
    options.splice(pos,0,right)
    const answer='ABC'[pos],shape='paper-'+point+'-'+i
    const prompt=stem+'\n'+options.map((x,n)=>'ABC'[n]+'. '+x).join('\n')
    items.push({skill,point,title,shape,id:shape,material:shape,revision:1,prompt,answer,hint,choice:true,
      why:right+'。'+why,reserved:i>=5,level:i<2?2:3,transfer:true,source:'teacher-library'})
  })
}
choices('third',[
 ['Every morning, Zoe ___ her dog before breakfast.','walks','walk','walking','Zoe 是第三人称单数，习惯性动作加 s。'],
 ['My cousins often ___ lunch at school.','have','has','having','cousins 是复数，用原形。'],
 ['The train to the hills ___ here on Fridays.','stops','stop','stopping','主语是 train，hills 不是主语。'],
 ['Neither of the two keys ___ the door.','opens','open','opening','正式书面语中，neither of 后面的谓语用单数。'],
 ['The girl with two parrots ___ French at home.','studies','study','studys','主语 girl 为单数，辅音字母加 y 变 ies。'],
 ['Each of my friends ___ a different bus to school.','takes','take','taking','主语是 each，表示每一个人。'],
 ['The news from both camps ___ good today.','sounds','sound','sounding','news 是不可数名词，作主语按单数处理。']
])
choices('past',[
 ['We ___ the science museum last Saturday.','visited','visit','visiting','last Saturday 指过去。'],
 ['The wind ___ my hat away yesterday.','blew','blow','blows','blow 的过去式为 blew。'],
 ['I ___ a noise and opened the door.','heard','hear','hearing','两个并列动作都发生在过去。'],
 ['Mia did not ___ the last train yesterday.','catch','caught','catches','did 已表示过去，后面用原形。'],
 ['When I was six, my uncle ___ me to swim.','taught','teaches','teached','teach 的过去式是 taught。'],
 ['The light went out, so I ___ a candle.','lit','light','lights','went 和 lit 都描述过去的动作。'],
 ['How long did it ___ you to fix the lamp?','take','took','taken','问句开头已有 did，谓语用原形。']
])
choices('doing',[
 ['Look! The cat ___ under the gate.','is crawling','crawling','are crawling','cat 是单数，正在进行用 is crawling。'],
 ['We ___ for the bus right now.','are waiting','is waiting','waiting','we 搭配 are。'],
 ['Listen! Someone ___ upstairs.','is singing','are singing','singing','someone 作主语用单数。'],
 ['At the moment, my brother and I ___ the room.','are painting','am painting','paints','主语是两个人，用 are。'],
 ['Be quiet. The baby ___.','is sleeping','are sleeping','sleeping','需要完整的 be 加现在分词。'],
 ['Why ___ you carrying two bags right now?','are','is','do','问句把 are 放到 you 前面。'],
 ['The players on our team ___ around the field now.','are running','is running','are runing','主语是 players，run 要双写 n。']
])
choices('there',[
 ['There ___ a note on the door.','is','are','has','a note 是单数。'],
 ['There ___ two bridges across the river.','are','is','have','two bridges 是复数。'],
 ['There ___ some milk in the bottle.','is','are','have','milk 不可数。'],
 ['There ___ no seats left when we arrived.','were','was','are','过去的复数 seats 用 were。'],
 ['___ there any paper in the printer now?','Is','Are','Does','paper 指纸张，不可数。'],
 ['There ___ a large crowd outside the hall last night.','was','were','is','a large crowd 在这里作为一个整体，且是过去。'],
 ['How many ways ___ there to reach the station?','are','is','do','how many ways 表示复数。']
])
choices('ask',[
 ['___ your father drive to work every day?','Does','Is','Do','一般现在时，第三人称单数用 does。'],
 ['___ you tired after the game yesterday?','Were','Did','Are','tired 是形容词，过去的 you 搭配 were。'],
 ['___ the boys play chess at lunch every day?','Do','Does','Are','实义动词 play 搭配复数主语，用 do。'],
 ['___ she bring the map yesterday?','Did','Does','Was','过去的动作借 did 提问。'],
 ['___ your sister working from home today?','Is','Does','Are','进行时将 is 放句首。'],
 ['Does Leo ___ his lunch at home on Sundays?','eat','eats','ate','助动词后用原形。'],
 ['___ the new keys in your bag now?','Are','Do','Is','谓语是 be，复数 keys 搭配 are。']
])
choices('compareEn',[
 ['This path is ___ than the road.','shorter','shortest','short','两者比较用 shorter。'],
 ['My old bag is ___ than this one.','heavier','heavyer','heaviest','heavy 变 y 为 i 再加 er。'],
 ['Her second story was ___ than her first.','more interesting','most interesting','interesting','长形容词前加 more。'],
 ['The garden looks much ___ than before.','better','more better','best','good 的比较级为 better，不叠加 more。'],
 ['A bike is usually ___ than a car.','less expensive','least expensive','not expensive','less expensive 表示价格更低。'],
 ['The more I read, the ___ the text becomes.','clearer','clearest','clear','the 加比较级成对表示越……越……。'],
 ['Of the two plans, this is the ___ one for winter.','safer','safest','more safer','两者中更安全的那个用 the safer one。']
])
export const languageItems=items

choices('evidenceZh',[
 ['收摊时，菜贩接过一把淌着水的伞，听说是孩子刚买的，就把伞放在秤盘旁。他称好菜，扯下一只旧塑料袋套在伞尖上，才把菜递过去。回家路上，孩子发现新裤子还是干的。\n哪处最能体现菜贩留心别人没有说出口的需要？','在滴水的伞尖套上塑料袋','听说伞是新买的','收摊前给孩子称好菜','“伞尖”和“干的裤子”形成照应，说明他预见了可能的麻烦。'],
 ['巷子里修路，邮车开不进来。老人照旧在三点钟摆一把椅子等信。邮递员提前在地图上画了条绕行路线，午饭少吃了半碗。三点差一分，院门被敲响了。\n哪组细节最能说明准时送达是事先努力的结果？','画绕行路线、提前一分钟敲门','邮车开不进来、老人照旧等信','老人摆椅子、院门被敲响','要把事前的准备和最终结果联系起来。'],
 ['合唱排练时，小林的声音最响。老师让他站到最后一排。他起初闷闷不乐。第二天，他主动把自己的录音调低，边听边在谱上圈出同伴换气的位置。演出那天，最后一个音收得格外整齐。\n小林开始懂得合作，最直接的证据是什么？','主动听同伴并标出换气位置','按老师要求站到后排','演出的最后一个音很整齐','判断人物态度变化，优先找他自主作出的选择。'],
 ['新馆开张后，旧书店仍把一张矮凳留在门外。起先我以为那是老板晒太阳的地方。一个下午，有人站到书架前踮脚，老板立刻把凳子递过去。人走后，他又把凳子放回门外伸手可及的地方。\n哪两个动作合起来最能修正“我”起初的判断？','立刻递凳，事后放回方便取用的位置','读者踮脚，新馆开张','留凳在门口，我以为老板要晒太阳','递凳表明用途，放回原处表明这种方便会持续提供。'],
 ['比赛暂停，教练把战术板翻到空白面。刚刚失误的队员低头等着挨批。教练却把笔塞进他手里，站到了队员们身后。片刻后，白板上有了第一条箭头。\n哪些细节最能支撑“教练愿意把决定权交给队员”？','递笔并退到队员身后','比赛暂停并翻过战术板','队员低头，白板上出现箭头','把工具交出去并退出中心位置，比结果更能直接支持判断。'],
 ['雨后，志愿者把倒下的指路牌扶正，却没有立刻离开。他蹲到孩子的高度，又从轮椅停靠线旁望了望，最后把牌子挪开半米。合影时，他站在最外侧，半张脸被伞遮住了。\n哪项证据最能说明他的调整考虑了不同使用者？','从孩子和轮椅使用者的视角检查','扶正倒下的指路牌','合影时没有抢占中间位置','题干的限定是“不同使用者”，两个观察位置直接对应。'],
 ['第一版调查表发出后，回收率很高。组员们都说可以写结论了。阿敏把空白问卷放在桌上，问：“那些没有填表的人住在哪几栋？”她发现没有电梯的两栋楼，几乎没有人答卷。第二天她带着纸笔逐层敲门。\n哪组细节最能说明阿敏意识到了样本可能有偏差？','查找没填表的住户分布，再到缺失的楼栋走访','发现回收率高，组员建议写结论','摆出空白表格，第二天带了纸笔','证据要同时体现发现代表性不足和针对它采取行动。']
])
choices('mainZh',[
 ['校门口有两条路。铺着石砖的一条最近，另一条经过菜园，要多走五分钟。开学时，大家争着走近道。春天以后，许多孩子却每天在菜园绕一圈。有人发现第一根黄瓜弯成了钩，有人记下蜗牛爬过一片叶子要多久。期末，班里办了一场没有人布置过的观察展。\n哪一句最能概括全文？','主动放慢脚步，日常小路也能变成观察课堂','学校里石砖路更近，孩子们熟悉了校园','观察展让学生开始绕道去菜园','选择需要同时解释绕路和自发办展，注意因果顺序。'],
 ['哥哥修车时总让我扶着手电。后来我嫌无聊，把灯靠在墙上，光斑很快滑到了车轮外。哥哥没责怪我，只让我试着拧一颗螺丝。螺母上的小缺口忽明忽暗，我终于懂了，那个看似什么也没做的人，一直在跟着另一双手移动。\n这段文字主要表达什么？','看似简单的配合，也需要理解和专注','修车最重要的是选合适的灯','学会拧螺丝就能独立修车','结尾“跟着另一双手移动”点出了对协作的重新认识。'],
 ['新来的同学说话轻，讨论时很少有人听见。组长把发言改成先写纸条，再轮流读。第一次，纸条上只有三个字。几周后，那三个字长成了完整的实验计划。展板下，组长把那张有折痕的小纸条也贴了上去。\n作者最想强调什么？','合适的表达机会能让想法逐渐长大','书面讨论总比口头讨论高效','科学展板应该保存实验全部记录','注意“纸条”前后的变化和促成变化的做法。'],
 ['古桥修复后，石栏上还留着一道很深的车辙。游客要求把它补平，师傅却把早年运粮的照片放在桥边。照片里，推车的人在同一处侧身用力。此后经过那里的人，常常先低头看，再抬头看。\n文章围绕车辙表达了什么？','旧痕迹能让今天的人看见过去的生活','古桥修复的前提是恢复平整','旧照片比实物更适合讲述历史','车辙和照片互为解释，末句写出了理解的过程。'],
 ['辩论队把最有把握的论点写在黑板上，逐条寻找反例。有人不理解：“我们是在帮对手吗？”队长没有回答。比赛时，对方提出了他们没想到的情形。台上同学停了一会儿，主动缩小了原来结论的适用范围。回校后，队长在记录上圈出了这次停顿。\n哪项理解最完整？','检验和修正自己的判断比维护绝对说法更重要','寻找反例可以预知对手的所有问题','辩论中遇到陌生问题应该尽量拖延','圈出停顿是肯定认真判断与修正，文中也明确写了没想到的情形。'],
 ['今年的班级地图不画楼房，只画声音。早上是早餐铺的油响，中午是修鞋摊敲钉子的脆响。到了冬天，一片区域被留白了。大家走过去才知道，修鞋师傅搬了家。孩子们在空白处贴上了一句采访：“我每天都经过，今天才发现我记得他的声音。”\n结尾怎样深化了全文？','记录声音让人察觉习以为常的生活联系','四季变化会让社区逐渐安静下来','声音地图比传统地图更方便寻找店铺','留白引出了对缺席者的记忆，意义超出了声音本身。'],
 ['河边装上自动水尺后，老站长仍每天抄一遍读数。实习生觉得多此一举。某晚仪器显示水位平稳，他却注意到石阶只剩了两级，查出传感器被树枝卡住。故障排除后，他没有拆掉仪器，只在值班表里加了一栏“现场所见”。\n最恰当的主旨是什么？','可靠的判断需要让技术数据与现场观察相互验证','熟练的经验足以取代测量仪器','应当在每座桥边安装更多传感器','结尾既保留仪器又增加观察，排除了只相信一方的解读。']
])
choices('writeZh',[
 ['作文要写“我在等成绩时很紧张”，以下哪个句子用动作表现了紧张？','叫到我前一个名字时，我把准考证的角又折了一遍。','我紧张得不得了，真的特别紧张。','讲台上的试卷叠得整整齐齐。','“又折了一遍”把等待中的不安变成反复的小动作。'],
 ['要表现父亲送别时的不舍，又不直接说出情绪，哪句最合适？','车都要开了，他又伸手替我理了理早已平整的衣领。','父亲很舍不得我，他很爱我。','站台上的广播清楚地报出了车次。','“早已平整”与“又理了理”形成反差，留下了言外之意。'],
 ['“我第一次独自上台。”要在下一句写出由慌乱到镇定的变化，选哪句？','我把讲稿攥出一道皱纹，听到第一声回应，手指慢慢松开了。','礼堂里坐满了人，前排坐着几位老师。','我开始非常紧张，后来不紧张了。','同一只手先攥紧再松开，加上转折原因，变化就可信了。'],
 ['习作写雨天清洁工的认真。哪一句既紧扣“认真”，又没有堆砌赞美？','他已经走出几步，又折回来，把贴在排水口的一片叶子挑走。','他在大雨中穿着黄色的雨衣。','他是这个城市最伟大最美好的人。','“折回来”和“一片叶子”把认真落实到一个容易忽略的地方。'],
 ['文章开头写“奶奶总留一盏灯等我晚归”。结尾想用同一意象写出长大后的角色变化，选哪句？','听说她的车晚点，我把门廊的灯拧亮，又把椅子挪到窗边。','奶奶一直都爱我，我也很爱奶奶。','门廊换了新灯，灯罩是玻璃做的。','保留灯和等待，转换动作的主人，让首尾照应也有推进。'],
 ['同伴比赛失误后，“我”想安慰他又怕伤他自尊。哪一句最能用动作写出这份分寸？','我把写满安慰话的纸条塞回口袋，只把球递给他：“再来一次？”','我当着大家的面详细分析了他失败的原因。','我很同情他，于是反复说这次比赛不重要。','先收起纸条再递球，从动作选择中看见对对方感受的尊重。'],
 ['作文写“多年后重返旧教室”，想用听觉带出物是人非，哪句更合适？','我轻轻一推，门还像当年那样吱呀一声，里面却再没有人喊我的小名。','我忽然想起许多事，心中感慨万千。','走廊的尽头是一间翻新过的教室，墙很白。','用仍在的门声和消失的呼喊对照，听觉细节承担了情感。']
])
