// Editorial suggestions for grades 1–9. Only metadata and canonical reading links live here.
// Picture books use the source's own level and scene count. Books with a contents
// page open at a suggested chapter; the original index is always available too.
// These source editions carry a noncommercial condition. In the shared product
// the audio button offers our own reading guide, never a copy of their pages.
const guideOnly=new Set(['0009','0002','0271','0112','0234','0231','0030','0120','0003','0067','0129'])
function picture(grade,lang,code,title,caption,level,pages){
  return {grade,lang,title,caption,level,pages,guide:guideOnly.has(code),source:'Storybooks Canada',
    url:'https://www.storybookscanada.ca/stories/'+lang+'/'+code+'/'}
}
function classic(grade,lang,title,caption,toc,url){
  const source=lang==='en'?'Lit2Go':new URL(url).hostname==='www.wenxue360.com'?'文学360':'古文岛'
  return {grade,lang,title,caption,toc,url,source,guide:true}
}
export const books=[

  // 1 年级
  picture(1,"zh","0087","我喜欢看书","找一找，谁在陪我读书？",1,8),
  picture(1,"zh","0327","数数动物","边读边数，一共有几种动物？",1,8),
  picture(1,"zh","0156","很饿的鳄鱼","猜猜鳄鱼下一步会做什么。",1,5),
  picture(1,"zh","0009","我的小猫猫在哪儿？","小猫可能藏在哪儿？",1,8),
  classic(1,"zh","小学古诗文","咏鹅",
    "https://www.guwendao.net/gushi/xiaoxue.aspx","https://www.guwendao.net/shiwenv_eeb3869b6242.aspx"),
  picture(1,"en","0087","I like to read!","我喜欢看书",1,8),
  picture(1,"en","0327","Counting animals","数数动物",1,8),
  picture(1,"en","0002","Look at the animals","看看农场里的动物",1,8),
  picture(1,"en","0271","Two","两个",1,5),
  picture(1,"en","0112","My body","我的身体",1,8),

  // 2 年级
  picture(2,"zh","0111","为什么河马没有毛发","用自己的话讲讲河马的故事。",2,8),
  picture(2,"zh","0296","卖香蕉的汤姆","汤姆是怎么卖香蕉的？",2,12),
  picture(2,"zh","0089","和植物聊天的卡莱","如果植物能回答，它会说什么？",2,8),
  picture(2,"zh","0234","球星安迪斯瓦","安迪斯瓦是怎么争取上场的？",2,8),
  classic(2,"zh","童趣古诗选","池上",
    "https://www.guwendao.net/gushi/ertong.aspx","https://www.guwendao.net/shiwenv_a8f44614071a.aspx"),
  picture(2,"en","0009","Where is my cat?","我的小猫猫在哪儿？",1,8),
  picture(2,"en","0231","Weather book","气象书",1,8),
  picture(2,"en","0030","Feelings","感情",1,5),
  picture(2,"en","0120","Hair","头发",1,8),
  picture(2,"en","0003","School clothes","校服",1,8),

  // 3 年级
  picture(3,"zh","0006","阿南西和智慧","阿南西想把智慧藏在哪里？",3,6),
  picture(3,"zh","0110","一粒小种子：旺加里·马塔伊的故事","一粒种子能带来哪些改变？",3,12),
  picture(3,"zh","0141","鸡和千足虫","说说这场球赛为什么特别。",3,12),
  picture(3,"zh","0315","萨可满的歌声","歌声给谁带来了安慰？",3,18),
  classic(3,"zh","唐诗三百首","登鹳雀楼",
    "https://www.guwendao.net/gushi/tangshi.aspx","https://www.guwendao.net/shiwenv_c90ff9ea5a71.aspx"),
  picture(3,"en","0156","The hungry crocodile","很饿的鳄鱼",1,5),
  picture(3,"en","0008","What are you doing?","你在做什么？",1,8),
  picture(3,"en","0067","Cooking","做菜",1,8),
  picture(3,"en","0129","Lazy little brother","贪玩的弟弟",1,7),
  picture(3,"en","0302","Fire","火",1,8),

  // 4 年级
  picture(4,"zh","0294","奶奶的香蕉","找出奶奶保守的秘密。",4,10),
  picture(4,"zh","0243","和奶奶一起过暑假","挑一件最难忘的暑假趣事。",4,20),
  picture(4,"zh","0324","离家进城的那一天","找一处表现离家心情的细节。",3,16),
  classic(4,"zh","山海经","北山经 · 精卫填海",
    "https://www.guwendao.net/guwen/book_4e6b88d8a0bc.aspx","https://www.guwendao.net/guwen/bookv_9a338e45843d.aspx"),
  classic(4,"zh","世说新语","言语 · 咏雪",
    "https://www.guwendao.net/guwen/book_bbf0d02a401c.aspx","https://www.guwendao.net/guwen/bookv_eb58d31206cc.aspx"),
  picture(4,"en","0001","A very tall man","一个很高的人",2,11),
  picture(4,"en","0095","Zama is great!","赞玛很棒！",2,12),
  picture(4,"en","0296","Tom the banana seller","卖香蕉的汤姆",2,12),
  picture(4,"en","0089","Khalai talks to plants","和植物聊天的卡莱",2,8),
  picture(4,"en","0210","Tingi and the cows","丁吉和奶牛",2,11),

  // 5 年级
  picture(5,"zh","0201","驴孩子","从哪一刻开始，故事发生了转折？",3,20),
  picture(5,"zh","0291","福思的姐姐说了什么","猜一猜姐姐的下一句话。",4,13),
  classic(5,"zh","西游记","第七回 · 八卦炉中逃大圣",
    "https://www.guwendao.net/guwen/book_1641abe161ce.aspx","https://www.guwendao.net/guwen/bookv_b210afcc1607.aspx"),
  classic(5,"zh","三国演义","第四十六回 · 孔明借箭",
    "https://www.guwendao.net/guwen/book_7c943e528bd4.aspx","https://www.guwendao.net/guwen/bookv_58ce87676025.aspx"),
  classic(5,"zh","宋词三百首","水调歌头 · 明月几时有",
    "https://www.guwendao.net/gushi/songsan.aspx","https://www.guwendao.net/shiwenv_632c5beb84eb.aspx"),
  picture(5,"en","0111","Why hippos have no hair","为什么河马没有毛发",2,8),
  picture(5,"en","0234","Andiswa Soccer Star","球星安迪斯瓦",2,8),
  picture(5,"en","0027","Decision","决定",2,16),
  picture(5,"en","0004","Goat, Dog, and Cow","山羊、野狗、和水牛",2,8),
  picture(5,"en","0337","Children of wax","蜡做的孩子",2,11),

  // 6 年级
  picture(6,"zh","0052","辛波薇亚","圈出主人公心情变化的转折点。",5,16),
  picture(6,"zh","0262","玛格威","谁帮助玛格威改变了生活？",5,16),
  classic(6,"zh","红楼梦","第四十回 · 两宴大观园",
    "https://www.guwendao.net/guwen/book_a09880163008.aspx","https://www.guwendao.net/guwen/bookv_ebdff892f0e9.aspx"),
  classic(6,"zh","乐府诗集精选","木兰诗",
    "https://www.guwendao.net/gushi/yuefu.aspx","https://www.guwendao.net/shiwenv_2d6b0c83a500.aspx"),
  classic(6,"zh","天工开物","上篇 · 乃粒",
    "https://www.guwendao.net/guwen/book_289e1e12ab2a.aspx","https://www.guwendao.net/guwen/bookv_6c1d48755d6a.aspx"),
  picture(6,"en","0006","Anansi and Wisdom","阿南西和智慧",3,6),
  picture(6,"en","0158","Hen and Eagle","母鸡和老鹰",3,10),
  picture(6,"en","0141","Chicken and Millipede","鸡和千足虫",3,12),
  picture(6,"en","0324","The day I left home for the city","离家进城的那一天",3,16),
  classic(6,"en","Peter Rabbit and Other Stories","彼得兔的故事",
    "https://etc.usf.edu/lit2go/148/peter-rabbit-and-other-stories/","https://etc.usf.edu/lit2go/148/peter-rabbit-and-other-stories/4923/the-tale-of-peter-rabbit/"),

  // 7 年级
  classic(7,"zh","朝花夕拾","从百草园到三味书屋",
    "https://www.wenxue360.com/zhaohuaxishi/","https://www.wenxue360.com/archives/2951.html"),
  classic(7,"zh","初中古诗文","观沧海",
    "https://www.guwendao.net/gushi/chuzhong.aspx","https://www.guwendao.net/shiwenv_630c04c81858.aspx"),
  classic(7,"zh","论语","学而篇",
    "https://www.guwendao.net/guwen/book_1bd76a1c3d01.aspx","https://www.guwendao.net/guwen/bookv_ef5866d11f0a.aspx"),
  classic(7,"zh","梦溪笔谈","技艺 · 活字印刷",
    "https://www.guwendao.net/guwen/book_076e2373fc61.aspx","https://www.guwendao.net/guwen/bookv_5cf31227e4ea.aspx"),
  classic(7,"zh","史记","项羽本纪",
    "https://www.guwendao.net/guwen/book_7723bfd24ca1.aspx","https://www.guwendao.net/guwen/bookv_0f6938f14891.aspx"),
  picture(7,"en","0110","A Tiny Seed: The Story of Wangari Maathai","一粒小种子：旺加里·马塔伊的故事",3,12),
  picture(7,"en","0201","Donkey Child","驴孩子",3,20),
  picture(7,"en","0315","Sakima’s song","萨可满的歌声",3,18),
  classic(7,"en","Aesop's Fables","伊索寓言 · 蚂蚁和蚱蜢",
    "https://etc.usf.edu/lit2go/35/aesops-fables/","https://etc.usf.edu/lit2go/35/aesops-fables/366/-the-ant-and-the-grasshopper/"),
  classic(7,"en","The Wonderful Wizard of Oz","绿野仙踪 · 龙卷风",
    "https://etc.usf.edu/lit2go/158/the-wonderful-wizard-of-oz/","https://etc.usf.edu/lit2go/158/the-wonderful-wizard-of-oz/2747/chapter-1-the-cyclone/"),

  // 8 年级
  classic(8,"zh","诗经","蒹葭",
    "https://www.guwendao.net/gushi/shijing.aspx","https://www.guwendao.net/shiwenv_15cd220102d6.aspx"),
  classic(8,"zh","列子","汤问 · 愚公移山",
    "https://www.guwendao.net/guwen/book_69c502d5c006.aspx","https://www.guwendao.net/guwen/bookv_d9df3320cd61.aspx"),
  classic(8,"zh","庄子","逍遥游",
    "https://www.guwendao.net/guwen/book_f38f3b211c76.aspx","https://www.guwendao.net/guwen/bookv_b13e9257d55d.aspx"),
  classic(8,"zh","水经注","卷三十四 · 三峡",
    "https://www.guwendao.net/guwen/book_938f9117e41d.aspx","https://www.guwendao.net/guwen/bookv_b7805b415c22.aspx"),
  classic(8,"zh","孟子","梁惠王上 · 第一节",
    "https://www.guwendao.net/guwen/book_9b11ea1dfd91.aspx","https://www.guwendao.net/guwen/bookv_3ba1e0568209.aspx"),
  picture(8,"en","0294","Grandma’s bananas","奶奶的香蕉",4,10),
  picture(8,"en","0243","Holidays with grandmother","和奶奶一起过暑假",4,20),
  classic(8,"en","Alice's Adventures in Wonderland","爱丽丝梦游仙境 · 兔子洞",
    "https://etc.usf.edu/lit2go/1/alices-adventures-in-wonderland/","https://etc.usf.edu/lit2go/1/alices-adventures-in-wonderland/1/chapter-i-down-the-rabbit-hole/"),
  classic(8,"en","Peter Pan","彼得·潘 · 第一章",
    "https://etc.usf.edu/lit2go/86/peter-pan/","https://etc.usf.edu/lit2go/86/peter-pan/1532/chapter-1-peter-breaks-though/"),
  classic(8,"en","The Secret Garden","秘密花园 · 第一章",
    "https://etc.usf.edu/lit2go/163/the-secret-garden/","https://etc.usf.edu/lit2go/163/the-secret-garden/2874/chapter-1-there-is-no-one-left/"),

  // 9 年级
  classic(9,"zh","水浒传","第二十三回 · 景阳冈武松打虎",
    "https://www.guwendao.net/guwen/book_062f613e0366.aspx","https://www.guwendao.net/guwen/bookv_d914eb0c0578.aspx"),
  classic(9,"zh","儒林外史","第五回 · 严监生疾终正寝",
    "https://www.guwendao.net/guwen/book_791063234900.aspx","https://www.guwendao.net/guwen/bookv_7a7b21965bb3.aspx"),
  classic(9,"zh","战国策","齐一 · 邹忌讽齐王纳谏",
    "https://www.guwendao.net/guwen/book_f78a4fd3134a.aspx","https://www.guwendao.net/guwen/bookv_865d9fbeb4eb.aspx"),
  classic(9,"zh","古诗三百首","木瓜",
    "https://www.guwendao.net/gushi/sanbai.aspx","https://www.guwendao.net/shiwenv_478043ea449a.aspx"),
  classic(9,"zh","搜神记","卷一",
    "https://www.guwendao.net/guwen/book_f18dc4b6b06d.aspx","https://www.guwendao.net/guwen/bookv_eb7f3a45cd93.aspx"),
  picture(9,"en","0052","Simbegwire","辛波薇亚",5,16),
  picture(9,"en","0262","Magozwe","玛格威",5,16),
  classic(9,"en","The Adventures of Tom Sawyer","汤姆·索亚历险记 · 第一章",
    "https://etc.usf.edu/lit2go/34/the-adventures-of-tom-sawyer/","https://etc.usf.edu/lit2go/34/the-adventures-of-tom-sawyer/5430/chapter-1/"),
  classic(9,"en","Treasure Island","金银岛 · 老海盗",
    "https://etc.usf.edu/lit2go/81/treasure-island/","https://etc.usf.edu/lit2go/81/treasure-island/1934/part-one-the-old-buccaneer-chapter-1-the-old-sea-dog-at-the-admiral-benbow/"),
  classic(9,"en","The Adventures of Sherlock Holmes","福尔摩斯探案集 · 红发会",
    "https://etc.usf.edu/lit2go/32/the-adventures-of-sherlock-holmes/","https://etc.usf.edu/lit2go/32/the-adventures-of-sherlock-holmes/346/adventure-2-the-red-headed-league/"),
]
export function booksForGrade(grade){
  return books.filter(book=>book.grade===grade)
}
