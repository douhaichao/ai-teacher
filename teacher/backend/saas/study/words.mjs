const list=[
 ['morning','/ˈmɔːnɪŋ/','早晨','I read in the morning.'],
 ['breakfast','/ˈbrekfəst/','早饭','What do you want for breakfast?'],
 ['water','/ˈwɔːtə/','水','May I have some water?'],
 ['school','/skuːl/','学校','We walk to school.'],
 ['friend','/frend/','朋友','This is my friend Amy.'],
 ['under','/ˈʌndə/','在……下面','My bag is under the chair.'],
 ['library','/ˈlaɪbrəri/','图书馆','Let’s go to the library.'],
 ['usually','/ˈjuːʒuəli/','通常','I usually take the bus.'],
 ['today','/təˈdeɪ/','今天','What day is it today?'],
 ['week','/wiːk/','周','Our class meets twice a week.'],
 ['early','/ˈɜːli/','早地','We got up early.'],
 ['window','/ˈwɪndəʊ/','窗户','Could you open the window?'],
 ['before','/bɪˈfɔː/','在……之前','Wash your hands before lunch.'],
 ['behind','/bɪˈhaɪnd/','在……后面','The park is behind the shop.'],
 ['together','/təˈɡeðə/','一起','Let’s do our homework together.'],
 ['practice','/ˈpræktɪs/','练习','We have football practice on Friday.'],
 ['instead','/ɪnˈsted/','代替','Try this one instead.'],
 ['quiet','/ˈkwaɪət/','安静的','Please be quiet here.'],
 ['ready','/ˈredi/','准备好的','Are you ready to go?'],
 ['tomorrow','/təˈmɒrəʊ/','明天','See you tomorrow.']
]
// Oral examples are optional. The student need not record a voice or use a microphone.
export const tenseExamples={
  4:{sample:'I walk to school every day. Yesterday I walked to school.',
    alternate:'I usually play at home. Yesterday I played in the park.',
    transfer:'Every Sunday I visit my aunt. Last Sunday I ___ my aunt. (visit)'},
  7:{sample:'Yesterday Ana packed her bag and went to the library.',
    alternate:'Did Ben take the bus? No, he walked to school.',
    transfer:'Leo ___ his keys and ran home. (find)  Did he ___ them in the park? (find)'}
}

export function dailyWords(start,count){
  return Array.from({length:count},(_,i)=>{
    const [word,ipa,meaning,sentence]=list[(start+i)%list.length]
    return {word,ipa,meaning,sentence}
  })
}
