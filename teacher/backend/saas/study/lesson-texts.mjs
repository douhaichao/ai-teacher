// Local editorial notes are edition-specific. Never send one during a check,
// expose another page's content, or use a partial selection as the full text.
const notes=new Map([
  ['en-quietbus',['a42921fa00dca0844ee5',8,'读到人数时先找出统计对象。比较两个数字之前，先问它们来自同一批人吗？']],
  ['en-newticket',['e7264d207017d69d9546',4,'遇到通知和回信，分开圈出时间、对象和入场条件。试着说清每个条件限制的是谁。']],
  ['en-newbridge',['9586ddb545d7ec9adeca',5,'把设计者的猜想和孩子们实际做的事分开记。哪句话让你改变了看法？']],
  ['en-newlunch',['ac4dcb0a1c4fe3959a09',5,'看到比较级先问“和什么比”。试着找出文中记录了什么、又缺了什么。']],
  ['en-asp0189',['1bf2765353693b30cd69',16,'把人物说的话和实际动作配成两列。找一处前后不一致的地方。']]
])
export function evidenceLesson(book){
  const [edition,count,tip]=notes.get(book.id)??[]
  if(book.grade===7&&book.version===edition&&book.pages.length===count)return tip
}
