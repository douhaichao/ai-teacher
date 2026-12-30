// Edited junior reading sets for the exact full texts. Each evidence number
// indexes a sentence in that edition. Never match on a title or an excerpt.
const choice=(evidence,prompt,correct,wrongOne,wrongTwo,wrongThree,why)=>
  ({prompt,correct,wrongOne,wrongTwo,wrongThree,evidence,why})
const point=(evidence,ask,key)=>({ask,key,evidence})
const sets=new Map()
function add(id,version,grade,count,level,questions,a,b,sample){
  sets.set(id,{version,grade,count,level,questions,written:{points:[a,b],sample}})
}
add('zh-newstone','a2f9e73d360623e681e2',7,3,0,[
  choice(15,'下列关于两方印的说法，哪一项符合原文？',
    '我带着完整的印参展，刻坏的青石边上却留下了改刻的设想。',
    '我用带有梅枝的印参展，没用完的图样贴在印的侧面。',
    '展览结束后我把刻坏的印收进抽屉，还画了三种补救图。',
    '刻坏的印被磨平后摆在书包旁，我用它参加了迎春展。',
    '参展的印端端正正，抽屉里的青石却只有半个春字。梅枝还只是纸上的设想。'),
  choice(20,'两次挪动台灯都出现在关键时刻。由此可以推断外公怎样看待这次失误？',
    '他愿意陪我看清失误，把动手想办法的机会留给我。',
    '他认为灯光太暗导致我失手，换个角度下刀就能改好。',
    '他觉得当年没有替我刻好，想趁搬家前再完成一方印。',
    '他想让我记住先描字再翻纸的步骤，以免再写反字。',
    '第一次他请我摸刻痕，第二次他靠在柜台等。动作相近，都给了我自己观察的时间。'),
  choice(23,'如果把标题换成《参加迎春展》，最容易失去原题中的哪一层含义？',
    '一处失误贯穿过去与现在，见证我面对困难的方式发生变化。',
    '一件展品串起旧街搬迁前后不同的邻里关系。',
    '一次展览让我第一次懂得反着写字的刻印技法。',
    '一方获奖的印见证我从学徒成长为独立的刻印师。','参展只占故事一小段，刻痕却让读者把当年扔刀和如今要纸两个动作联系起来。')
],point(21,'面对同一道刻痕，我的行动前后有什么变化？','从不肯摸刻痕、扔刀跑开，到耐心触摸、准备设计。'),
  point(23,'为什么结尾的“要了一张纸”比“立刻补上一刀”更符合这种变化？','要纸表明我愿意先思考补救办法，不再急于动手或逃避。'),
  '当年我扔下刻刀跑开，如今我耐心地摸清刻痕。先要纸意味着我愿意像贴在石头旁的图样那样，先设计补救办法再下刀。')
add('zh-newroute','1ed37360da5592e91e32',8,4,1,[
  choice(16,'把材料与它所能确认的事实配对，哪一项准确？',
    '借用簿记着上午还尺的时间，短讯交代了分队照片在下午拍摄。',
    '校刊短讯说明下午拍了全校合影，借用簿说明谷清当时不在场。',
    '另一位队员记得小谷转学，因而能确定转学在拍照之前。',
    '照片背面写着全体队员，由此可以确定当年队里只有六人。','注意上午和下午的区别。回忆没有准确日期，画面中的人数也不能代替队员名册。'),
  choice(26,'从顾老师两次暂缓改动展板的做法，可以推断出什么？',
    '她重视线索，也要求把可以确认的事实和有待查证的说法分开。',
    '她认为照片比借用簿可信，因此打算撤掉所有文字材料。',
    '她认可小谷正在测距的说法，只是在等待家属同意署名。',
    '她担心观众质疑展览，决定把不同回忆留在档案室里。','顾老师保留不同说法，又带相机去核实新线索。暂缓下结论不等于拒绝记录。'),
  choice(24,'哪一项最能概括布展过程中解决分歧的办法？',
    '照片说明只写入镜者，旁边陈列补充材料，并留出继续求证的空间。',
    '把两位老队员的回忆合为一段，用来补足合影中缺少的第七人。',
    '按借用簿上的名字重排队员名单，等找到方格纸再补上分工。',
    '把照片背面的文字原样公布，让留言的观众决定该写几人。','说明写的是六名队员合影，旁边另放回忆和记录。两者承担的任务不同。')
],point(24,'展板旁特意留出两行空白，顾老师这样做的用意是什么？','邀请知情者补充线索，使尚未查清的历史可以继续得到核实。'),
  point(25,'哪处情节能说明这两行空白发挥了预期的作用？','有人留下电话，提供了可能存有画满圆点的纸的线索。'),
  '留白让参观者也能参与补充史料。第三天就有人写下电话，提供了可能找到画满圆点的纸的新线索。')
add('zh-newmean','9a9ea6af0adc3b37db93',9,4,2,[
  choice(11,'综合月报和现场记录，下面哪项判断成立？',
    '定时拍照得到的平均值不高，与部分下午有人排队的观察可以同时成立。',
    '四天里有三天出现等候，可以将周末四分之三的开放时间认定为满座。',
    '十几张空椅子前放有物品，可以将这些座位统一计为整日无人使用。',
    '座位总数乘以平均空座比例，就能得到下午两点可立即使用的座位数。','平均值会掩盖时段差异。观察到排队的天数不能直接换算成排队时长。'),
  choice(24,'若要检验“周末读者找不到合适的座位”这一说法，可以推断哪组记录更有用？',
    '按时段记录可立即使用的座位、等候人数及看过便离开的人数。',
    '把周末和工作日合并，统计一个月内的最高和最低入座人数。',
    '按到访先后记录每位等待读者的入座时间，剔除未入座者。',
    '增加午间拍照次数，以桌上出现物品的次数替代现场等候人数。','新表将供给和未满足的需求分别记录，尤其可以减少漏掉直接离开的读者的情况。'),
  choice(28,'下面哪一项最适合作为整组材料的副标题？',
    '从时段差异到环境变化，怎样让数字支持可靠的判断',
    '从六十到七十二，增加座位如何提高周末入座率',
    '从八人到三人，一张离座卡如何缩短每个人的等候时间',
    '从活动角到自习区，怎样用平均数确定改造面积','材料同时讨论测量和归因。试行中改变了多项条件，等候人数也不等于个人等候时间。')
],point(17,'请概括简报对试行结果作出的主要判断。','简报把高峰平均等候人数减少归功于离座卡。'),
  point(19,'文中还有哪一项变化能作为质疑这一判断的依据？说明它如何影响等候人数。','进门人数少了两成，需求本身下降也可能让等候者减少。若说明安静区调整可能增加合适座位，也可得分。'),
  '简报认为高峰等候人数从八人降到三人是离座卡的功劳。可是进门人数也少了两成，争用座位的人可能随之减少，无法单独确定离座卡的作用。')

add('en-newticket','e7264d207017d69d9546',7,4,0,[
  choice(10,'Which plan follows the rules in the festival guide?',
    'Nina collects her own card at nine and enters the building room at ten.',
    'Nina collects a card for her brother at nine and he builds a boat alone.',
    'Dad takes the children to the robot show ten minutes after it starts.',
    'Dad enters as a free carer and builds his own model with Nina.',
    '卡片九点起发放，需本人领取。免费入内照看孩子的成人不能参加活动，机器人表演开始后也不能入场。'),
  choice(12,'What can we infer about the time between ten and ten forty?',
    'Dad can watch over the boy at the show while Nina works on her boat.',
    'Nina can finish the full robot show before the building room opens.',
    'Dad must collect a time card before taking the boy to the show.',
    'The boy can wait alone in the show room while Dad helps Nina.',
    '两项活动十点同时开始，弟弟需要成人陪同。表演十点四十分结束，早于父亲离开的时间。'),
  choice(6,'Which is the main idea of the story?',
    'Nina uses several rules to plan a festival visit for her family.',
    'Nina compares two ticket prices to find the cheaper festival activity.',
    'Nina asks the office to move the robot show to an earlier time.',
    'Nina learns how to build a boat by following a festival guide.',
    '故事写她怎样核对时间、陪同和入场条件，没有介绍造船步骤或两种票价。')
],point(19,'What is Nina’s purpose in writing to the festival office?','确认只负责陪同的父亲是否需要买票。'),
  point(20,'What evidence shows that free entry does not give Dad the same rights as a ticket holder?','答复说明免费入内的陪同者不能参加活动。'),
  'Nina wants to check if Dad needs a ticket to look after her brother. The reply says free carers cannot join the activities.')
add('en-newgarden','803ae921fadc4e52d5d1',8,5,1,[
  choice(13,'Which description correctly connects the observations and the action taken?',
    'The afternoon photos showed the use of the grass, and the shelter was moved to the gate.',
    'The morning photos showed an empty flower garden, and the club planted more flowers there.',
    'The two groups photographed different days and compared the totals from last year.',
    'The club first suggested a walking route and then took photos to decide where to plant flowers.',
    '照片显示蝴蝶下午会移到草地上，学生出示照片后车棚改了选址。两组拍摄在同一时间进行。'),
  choice(15,'What can we infer about the club’s first message?',
    'A rise in one area could reflect a change of location instead of a rise across the school.',
    'A week of new photographs could give last year’s exact total for both areas.',
    'Counting only in the morning would remove the need to observe the grass.',
    'The afternoon photographs could prove that the total number had fallen since last year.',
    '上一年没有两地同时观察的资料。单个地点数量上升，并不能证明全校数量如何变化。'),
  choice(21,'Which would be the best title for this passage?',
    'A Bigger Picture from Both Sides of a Fence',
    'One Garden, Three Times as Many Butterflies at School',
    'A New Shelter Brings Butterflies to the Grass',
    'How a Walking Route Changed Butterfly Habits',
    '围栏两边的观察既改变了学生的认识，也影响了选址和网站内容。三倍增长只是早期说法。')
],point(11,'What was the purpose of taking photos in both areas at exactly the same time?','避免同一只蝴蝶飞过围栏后被两组重复计算。'),
  point(13,'What evidence shows why a count in just one area could depend on the time of day?','照片显示蝴蝶上午常在花园，下午转移到草地。'),
  'The groups wanted to avoid counting a butterfly twice. The pictures showed butterflies in the garden in the morning and on the grass later.')
add('en-newmuseum','8480f5622941b7c5359b',9,8,2,[
  choice(18,'Which pair of findings is supported by the passage?',
    'The letters differed from the sailor’s name and cut through paint covering an earlier repair.',
    'The letters matched two workers and the specialist dated the marks to the year of the voyage.',
    'The sailor received the box as a gift and the sales book identified the factory that supplied it.',
    'The friend worked in a factory and the letter confirmed that he made the box.',
    '刻痕穿过了覆盖旧修补处的漆层，能判断先后。销售记录涉及多个城镇，赠送者的工作地点也没有得到确认。'),
  choice(19,'What can we infer about naming the worker who left the factory in 1910?',
    'That choice would assume a link between the letters and the maker that the evidence does not establish.',
    'The voyage date rules him out because an object cannot be made before its first known journey.',
    'His leaving date makes him a stronger candidate than anyone who might have repaired the box later.',
    'The order of the paint and the cuts places his work on the box exactly two years before the voyage.',
    '姓名首字母相符仅提供线索，刻字者也可能是修理者。知道哪一层在上面仍无法确定刻字年代。'),
  choice(26,'Which would be the best title for the passage?',
    'An Unanswered Question Changes How a Museum Tells a Story',
    'A Factory Sales Book Finally Identifies a Sailor’s Friend',
    'How a Guide Replaced a Sailor’s Story with a Worker’s Life',
    'A Ship’s Records Reveal When a Wooden Box Was Repaired',
    '制作者的身份没有查明，展览却增加了调查过程，区分记录、观察与可能的解释。船舶档案回应的是另一个问题。')
],point(26,'What main idea about sharing uncertain findings does the new display express?','展示已知事实时要把观察、记录与未证实的推测区分开。'),
  point(29,'What evidence in the final scene shows that the guide applies this idea to a new question?','面对关于船只照片的新问题，讲解员拿出船舶档案供学生核实。'),
  'The museum separates facts from possible explanations. When the student questions the ship photograph, the guide shares the ship’s records for her to check.')

export function readingSet(book){
  const s=sets.get(book.id),plan=book.job?.teacher
  if(!s||book.version!==s.version||book.grade!==s.grade||book.pages.length!==s.count)return null
  if(plan&&(plan.target||plan.focus!=null||plan.resting?.length||plan.level!==s.level||plan.skills?.join()!=='0,1,2'))return null
  return {questions:s.questions,written:s.written}
}

// Longer seventh-grade transfer tasks. Keep the competing interpretations
// plausible and ask the student to distinguish a fact from an inference.
add('zh-latebell','2b9651ba3a3d60f6a809',7,12,2,[
  choice(45,'比对广播站的剪辑和“我”最后交的录音，下面哪一项最严谨？',
    '剪辑版删掉了两声铃之间的等待，文中没有逐秒交代最终十秒的具体内容。',
    '录音中间有十四秒空白，因此学姐删掉的部分没有留下校门口的声音。',
    '征集作品不能超过十秒，“我”便把两声铃和等待的全过程压缩到了十秒内。',
    '女孩最后补上两下掌声，足以证明她在耳机里听到了两声完整的铜铃。',
    '“空白”里仍有车铃、脚步和呼吸。作品的选择可以推想，不能把推想当作明确写出的剪辑方案。'),
  choice(25,'梁师傅让“我”反复站到拐角，又在敲铃时朝门口示意。把两处合起来，可以推断出怎样的用意？',
    '让敲铃者意识到铃声抵达不同地点时的差别，进而留意还在赶路的人。',
    '让录音者选出杂声最多的位置，以便考察防风罩能否如实记录脚步声。',
    '借拐角处声音微弱的事实，提醒“我”把第二槌敲得更重并及时收住余音。',
    '用早晨的实际情况提醒“我”，今后所有学生都要从巷口开始步行。',
    '站位把“我”从树下带到听铃者的位置。敲铃时他指向孩子，并没有示范力度或交代录音技巧。'),
  choice(63,'若把标题改成《最后一次敲铃》，下面哪一层意味最容易被削弱？',
    '树下故意推迟的一槌在展厅的两下掌声间得到回应，短暂的等待有了更长的回声。',
    '新旧报时方式的交接体现校园生活变化，毕业展承担了收藏过往事物的任务。',
    '从练习到正式敲铃，叙述者在梁师傅的帮助下逐渐学会了一项即将消失的技术。',
    '广播站的作品长度限制影响了创作者对素材的取舍，展览又带来新的观众。',
    '“最后一次”仍能指明新旧交替，却难以串起校门处的停顿、开头的等候和展厅里的掌声。')
],point(64,'开头“摊开掌心”，结尾“轻轻握了起来”。这种首尾照应有什么表达效果？','用手的动作把等待回应到终于被理解的心理变化写出来，收束开头留下的悬念。'),
  point(63,'有人说“女孩听懂了录音里没说出口的话”。请从她拍手的方式中找出证据并解释。','女孩特意在两次拍手间从容拉好书包带，重现了当日两声铃之间留给她整理自己的时间。'),
  '一摊一握把期待回应到终于释然的心情落在动作上，也回应了开头在等什么。女孩把整理书包带的时间留在两次拍手之间，就像那天有人在两声铃之间耐心等她进门。')
add('en-quietbus','a42921fa00dca0844ee5',7,8,2,[
  choice(25,'Which pair of facts correctly describes the train service available to the students?',
    'Club members may ride free after a certain time, but the train does not stop at Elm Hill.',
    'The train reaches the village after five fifteen, but only six students can use their school cards.',
    'Music practice ends at five, while the last train for the village leaves ten minutes earlier.',
    'The station is close to the school, while the bus drops passengers three kilometres from Elm Hill.',
    '火车优惠有时间和证件条件，且经过村庄时不停站。离村庄约三公里的是最近的火车站。'),
  choice(31,'Why can we infer that twenty-four is an unreliable prediction even if every student answered honestly?',
    'At least one regular passenger appears in both groups that the chair added together.',
    'Some students could walk home, so their positive answers should carry less weight.',
    'The trial was cancelled on one Friday, leaving the council with only one count.',
    'There were six empty seats, so the chair could not tell how many students wanted a ride.',
    '六名常客中至少一人也回答了愿意乘坐。即使没有人说谎，直接相加仍然重复计算。取消的是音乐排练。'),
  choice(50,'Which sentence best expresses the main idea behind the change in the narrator’s actions?',
    'To plan a service, look beyond the people already using it and ask who cannot use it and why.',
    'To keep an unpopular bus, collect passenger numbers on the day when the largest club meets.',
    'To compare two services, count the number of passengers in each vehicle at the point of departure.',
    'To make travel fair, divide the available money equally between routes and give every club a vote.',
    '开头关本子只统计上车者，结尾继续记录，转向了解那些想乘车却没坐上的人。')
],point(40,'Why is it risky to use the second trial Friday alone to predict demand on a normal Friday?','当天音乐排练取消，平时可能乘车的学生没有照常参加活动，因此九人可能低估正常需求。'),
  point(48,'What new evidence should the narrator collect on Wednesday to include people missed by a count on the bus?','统计想乘车却因没有座位而未能上车的学生人数。'),
  'Music practice was cancelled, so nine may be unusually low. Count students who want the Wednesday bus but cannot get a seat.')
