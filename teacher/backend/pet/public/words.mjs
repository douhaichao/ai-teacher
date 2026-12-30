// Each line is an English word, British IPA, Chinese meaning and an original example.
const primary = `apple|ˈæpl|苹果|I put an apple in my lunch box.
bread|bred|面包|Can I have some bread, please?
milk|mɪlk|牛奶|I drink milk with breakfast.
water|ˈwɔːtə|水|Please bring a bottle of water.
hungry|ˈhʌŋɡri|饥饿的|I am hungry after school.
plate|pleɪt|盘子|Put the cake on a plate.
rice|raɪs|米饭|I like rice with eggs.
orange|ˈɒrɪndʒ|橙子|Let's share this orange.
soup|suːp|汤|The soup is still hot.
juice|dʒuːs|果汁|I would like some juice.
garden|ˈɡɑːdn|花园|Let's play in the garden.
flower|ˈflaʊə|花|This flower smells sweet.
tree|triː|树|Sit under the tree with me.
river|ˈrɪvə|河流|We walk by the river.
bird|bɜːd|鸟|A little bird is singing.
cloud|klaʊd|云|That cloud looks like a cat.
windy|ˈwɪndi|有风的|It is windy today.
sunny|ˈsʌni|晴朗的|It's a sunny day.
rain|reɪn|雨|I can hear the rain.
leaf|liːf|树叶|I found a red leaf.
school|skuːl|学校|I walk to school with my friend.
classroom|ˈklɑːsruːm|教室|Our classroom is on the left.
teacher|ˈtiːtʃə|老师|My teacher reads us a story.
window|ˈwɪndəʊ|窗户|Please open the window.
pencil|ˈpensl|铅笔|May I use your pencil?
book|bʊk|书|This book is about the moon.
write|raɪt|写|Please write your name here.
read|riːd|读|I read a story every night.
listen|ˈlɪsn|听|Please listen to the music.
answer|ˈɑːnsə|回答|Can you answer this question?
family|ˈfæməli|家庭|My family likes to cook together.
sister|ˈsɪstə|姐妹|My sister can ride a bike.
brother|ˈbrʌðə|兄弟|My brother is six.
friend|frend|朋友|My friend has a new kite.
kitchen|ˈkɪtʃɪn|厨房|Mum is in the kitchen.
bedroom|ˈbedruːm|卧室|My bedroom is small and tidy.
chair|tʃeə|椅子|Please sit on this chair.
table|ˈteɪbl|桌子|Dinner is on the table.
clock|klɒk|钟|Look at the clock.
door|dɔː|门|Please close the door.
morning|ˈmɔːnɪŋ|早晨|Good morning, Dad!
evening|ˈiːvnɪŋ|傍晚|We take a walk every evening.
today|təˈdeɪ|今天|What day is it today?
early|ˈɜːli|早的|I have an early class.
happy|ˈhæpi|开心的|I am happy to see you.
tired|ˈtaɪəd|疲倦的|I feel tired after the game.
quiet|ˈkwaɪət|安静的|Please be quiet in the library.
help|help|帮助|Can you help me?
clean|kliːn|打扫|Let's clean our room.
wash|wɒʃ|洗|I wash my hands before lunch.
jump|dʒʌmp|跳|Can you jump over the line?
swim|swɪm|游泳|I can swim in the pool.
dance|dɑːns|跳舞|Let's dance together.
sing|sɪŋ|唱歌|We sing a song in class.
draw|drɔː|画|Can you draw a rabbit?
kite|kaɪt|风筝|My kite is high in the sky.
football|ˈfʊtbɔːl|足球|We play football after school.
bike|baɪk|自行车|I ride my bike to the park.
slow|sləʊ|慢的|The little turtle is slow.
fast|fɑːst|快地|My dog can run fast.`
const middle = `practice|ˈpræktɪs|练习（名词）|I have basketball practice after school.
improve|ɪmˈpruːv|提高|I want to improve my English.
habit|ˈhæbɪt|习惯|Reading before bed is a good habit.
decide|dɪˈsaɪd|决定|We need to decide what to pack.
prepare|prɪˈpeə|准备|Can you help me prepare lunch?
mistake|mɪˈsteɪk|错误|I made a mistake in the last question.
explain|ɪkˈspleɪn|解释|Could you explain this rule again?
remember|rɪˈmembə|记得|Please remember to bring your key.
useful|ˈjuːsfl|有用的|This map is very useful.
progress|ˈprəʊɡres|进步|You are making great progress.
journey|ˈdʒɜːni|旅行|How was your journey home?
station|ˈsteɪʃn|车站|I'll meet you outside the station.
traffic|ˈtræfɪk|交通流量|The traffic is heavy this morning.
museum|mjuˈziːəm|博物馆|The museum opens at nine.
ticket|ˈtɪkɪt|票|I booked a ticket for Saturday.
straight|streɪt|径直|Go straight and turn left.
opposite|ˈɒpəzɪt|在……对面|The shop is opposite the bank.
village|ˈvɪlɪdʒ|村庄|My grandparents live in a village.
arrive|əˈraɪv|到达|What time will you arrive?
leave|liːv|离开|We should leave before eight.
healthy|ˈhelθi|健康的|A healthy breakfast helps me study.
exercise|ˈeksəsaɪz|锻炼（名词）|Walking is good exercise.
enough|ɪˈnʌf|足够的|Did you get enough sleep?
fresh|freʃ|新鲜的|We bought some fresh fruit.
vegetable|ˈvedʒtəbl|蔬菜|What is your favourite vegetable?
stomach|ˈstʌmək|胃|My stomach hurts a little.
medicine|ˈmedsn|药|Keep the medicine in its box.
rest|rest|休息（名词）|Let's have a short rest.
energy|ˈenədʒi|精力|I have more energy in the morning.
relax|rɪˈlæks|放松|I like to relax with a book.
friendly|ˈfrendli|友好的|Our new neighbour is friendly.
patient|ˈpeɪʃnt|有耐心的|Please be patient with me.
honest|ˈɒnɪst|诚实的|Thank you for being honest.
careful|ˈkeəfl|小心的|Be careful on the wet floor.
invite|ɪnˈvaɪt|邀请|Can I invite my friends to dinner?
share|ʃeə|分享|Let's share this umbrella.
agree|əˈɡriː|同意|I agree with your idea.
advice|ədˈvaɪs|建议|Could you give me some advice?
promise|ˈprɒmɪs|承诺|I promise to be on time.
support|səˈpɔːt|支持|My parents support my dream.
environment|ɪnˈvaɪrənmənt|环境|We can help protect the environment.
recycle|ˌriːˈsaɪkl|回收利用|We recycle paper at school.
reduce|rɪˈdjuːs|减少|Let's reduce food waste.
protect|prəˈtekt|保护|These gloves protect my hands.
pollution|pəˈluːʃn|污染|Air pollution is a problem here.
forest|ˈfɒrɪst|森林|We went for a walk in the forest.
weather|ˈweðə|天气|What's the weather like today?
season|ˈsiːzn|季节|Spring is my favourite season.
temperature|ˈtemprətʃə|温度|The temperature is rising.
nature|ˈneɪtʃə|大自然|I love spending time in nature.
interest|ˈɪntrəst|兴趣|We share an interest in science.
collect|kəˈlekt|收集|I collect stamps from other countries.
challenge|ˈtʃælɪndʒ|挑战|Learning to skate is a challenge.
experience|ɪkˈspɪəriəns|经历|That trip was a wonderful experience.
different|ˈdɪfrənt|不同的|We have different hobbies.
special|ˈspeʃl|特别的|Today is a special day for us.
competition|ˌkɒmpəˈtɪʃn|比赛|I entered a writing competition.
future|ˈfjuːtʃə|未来|What will cities look like in the future?
possible|ˈpɒsəbl|可能的|Is it possible to meet tomorrow?
discover|dɪˈskʌvə|发现|I often discover new books here.`
export const words=Object.fromEntries([[4,primary],[7,middle]].map(([g,t])=>[g,t.split('\n').map(l=>{const [word,ipa,zh,line]=l.split('|');return {word,ipa,zh,line}})]))