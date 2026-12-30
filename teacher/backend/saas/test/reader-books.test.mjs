import {test} from 'node:test'
import assert from 'node:assert/strict'
import {books,booksForGrade} from '../../ui/reader-books.mjs'

test('grades 1–9 each have five distinct Chinese and five distinct English reading entries',()=>{
  const seen=new Set()
  for(let grade=1;grade<=9;grade++){
    const items=booksForGrade(grade)
    for(const lang of ['zh','en']){
      const titles=items.filter(b=>b.lang===lang).map(b=>b.title)
      assert.equal(titles.length,5)
      assert.equal(new Set(titles).size,5)
    }
    for(const book of items){
      assert.equal(book.grade,grade)
      assert.ok(book.title&&book.caption&&book.source)
      assert.ok(!seen.has(book.url))
      seen.add(book.url)
    }
  }
  assert.equal(seen.size,books.length)
  assert.deepEqual(booksForGrade(0),[])
  assert.deepEqual(booksForGrade(10),[])
})

test('every entry points at a reading page, with separate first-party chapter indexes',()=>{
  const domains={'古文岛':'www.guwendao.net','文学360':'www.wenxue360.com',Lit2Go:'etc.usf.edu','Storybooks Canada':'www.storybookscanada.ca'}
  for(const b of books){
    for(const href of [b.url,b.toc].filter(Boolean)){
      const page=new URL(href)
      assert.equal(page.origin,'https://'+domains[b.source])
      assert.equal(page.search+page.username+page.password+page.hash,'')
    }
    if(!b.toc){
      assert.equal(b.source,'Storybooks Canada')
      assert.match(new URL(b.url).pathname,new RegExp('^/stories/'+b.lang+'/[0-9]{4}/$'))
      assert.ok(b.level>=1&&b.level<=5&&b.pages>=5)
    }else{
      assert.notEqual(b.toc,b.url)
      if(b.lang==='en'){
        assert.equal(b.source,'Lit2Go')
        assert.ok(b.url.startsWith(b.toc))
        assert.match(b.url.slice(b.toc.length),/^\d+\/.+\/$/)
      }else{
        assert.match(b.url,/\/(bookv_|shiwenv_|archives\/)/)
      }
    }
  }
})
