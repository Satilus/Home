{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stripHtml = h => { try { return new DOMParser().parseFromString(String(h||''), 'text/html').body.textContent.trim(); } catch(e){ return String(h||'').replace(/<[^>]+>/g,''); } };
const store = { get(k, d){ try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch(e){ return d; } }, set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} } };
const STAR = '<svg width="12" height="12" viewBox="0 0 24 24" fill="var(--star)" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
const CHECK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const LABEL = { watching:'Дивлюся', planned:'Планую', watched:'Переглянуто', trash:'Розчарування' };
const TRASH = '👎';
const TYPE = { movie:'Фільм', series:'Серіал', anime:'Аніме' };
const TINTS = ['#5E5CE6','#FF9F0A','#30B0C7','#FF375F','#32D74B','#BF5AF2','#0A84FF','#AC8E68'];
const tint = id => { let h=0; for (const c of id) h=(h*31+c.charCodeAt(0))%997; return TINTS[h%TINTS.length]; };
const initials = t => t.split(/[\s:]+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase();

/* ---------- стартовий список ---------- */
const SEED = [
 ['a1','anime','watching','Фрірен, що проводжає в останню путь','Sousou no Frieren','2023','8.9',{ep:18,total:28},'Ельфійка-чарівниця, яка пережила своїх товаришів-героїв, вирушає в нову подорож і вчиться розуміти людей, яких колись ледве помічала.'],
 ['a2','anime','watching','Підняття рівня наодинці','Solo Leveling','2024','',{ep:7,total:12},'Найслабший мисливець на монстрів отримує таємничу систему, яка робить його сильнішим після кожного бою.'],
 ['a3','anime','watched','Атака титанів','Attack on Titan','2013','',{},'Людство ховається за велетенськими стінами від титанів-людожерів, доки юний Ерен не присягає знищити їх усіх.'],
 ['a4','anime','watched','Ковбой Бібоп','Cowboy Bebop','1998','',{},'Мисливці за головами на старому кораблі «Бібоп» мандрують Сонячною системою, ганяючись за нагородами й тікаючи від минулого.'],
 ['a5','anime','planned','Сталевий алхімік: Братерство','Fullmetal Alchemist: Brotherhood','2009','',{},'Брати Елріки шукають філософський камінь, щоб повернути тіла, втрачені під час забороненого алхімічного ритуалу.'],
 ['a6','anime','planned','Сага про Вінланд','Vinland Saga','2019','',{},'Юний Торфінн воює серед вікінгів, мріючи помститися вбивці батька, і поступово переосмислює ціну насильства.'],
 ['a7','anime','planned','86','86 EIGHTY-SIX','2021','',{total:23},'Республіка Сан-Магнолія вдає, що веде війну без жертв, але насправді на фронт відправляють «вісімдесятшістників» — людей, позбавлених прав. Капітан Шін і його загін воюють під керівництвом куратора Лени, яка вперше бачить у них людей.'],
 ['s1','series','planned','Аркейн','Arcane','2021','9.0',{},'Дві сестри опиняються по різні боки конфлікту між багатим Пілтовером і його темним підземним містом Зауном.'],
 ['s2','series','planned','Тед Лассо','Ted Lasso','2020','8.8',{},'Американського тренера з американського футболу запрошують очолити англійський футбольний клуб, хоча цієї гри він майже не знає.'],
 ['s3','series','planned','Одні з нас','The Last of Us','2023','8.7',{},'Контрабандист Джоел веде дівчинку Еллі через Америку, спустошену грибковою пандемією.'],
 ['s4','series','planned','Розділення','Severance','2022','8.7',{},'Працівникам корпорації розділили пам\'ять на робочу й особисту, і вони починають підозрювати, що компанія щось приховує.'],
 ['s5','anime','planned','Блакитноокий самурай','Blue Eye Samurai','2023','8.7',{},'У Японії доби Едо мечниця змішаного походження вирушає помститися чотирьом чоловікам, один з яких — її батько.'],
 ['s6','anime','planned','Непереможний','Invincible','2021','8.7',{},'Син наймогутнішого супергероя Землі отримує власні сили й дізнається темну правду про батька.'],
 ['s7','series','planned','Шоґун','Shogun','2024','8.6',{},'Англійський штурман потрапляє до Японії 1600 року й опиняється в центрі боротьби за владу між даймьо.'],
 ['s8','series','planned','Кіберпанк: Бігуни на межі','Cyberpunk: Edgerunners','2022','8.6',{},'Хлопець із нетрів Найт-Сіті стає найманцем, щоб вижити в місті, де технології поглинають людей.'],
 ['s9','series','planned','Ведмідь','The Bear','2022','8.5',{},'Шеф із ресторану високої кухні повертається в Чикаго, щоб урятувати сендвіч-закусочну загиблого брата.'],
 ['s10','series','planned','Пінгвін','The Penguin','2024','8.5',{},'Освальд Кобб пробивається на вершину кримінального світу Ґотема після подій фільму «Бетмен».'],
 ['s11','series','planned','Хід королеви','The Queen\'s Gambit','2020','8.5',{},'Сирота з неймовірним шаховим талантом підкорює шаховий світ 1960-х, водночас борючись із залежностями.'],
 ['s12','series','planned','Незвичайна адвокатка У Йон У','Extraordinary Attorney Woo','2022','8.5',{},'Молода юристка з аутизмом і феноменальною пам\'яттю починає працювати у великій сеульській фірмі.'],
 ['s13','series','planned','Андор','Andor','2022','8.4',{},'Шлях Кассіана Андора від дрібного злодія до одного з тих, хто запалив повстання проти Імперії.'],
 ['s14','series','planned','Дім Дракона','House of the Dragon','2022','8.3',{},'За два століття до «Гри престолів» дім Таргарієнів розколює боротьба за Залізний трон.'],
 ['s15','series','planned','Фоллаут','Fallout','2024','8.3',{},'Мешканка підземного сховища виходить на поверхню зруйнованого Лос-Анджелеса, щоб знайти викраденого батька.'],
 ['s16','series','planned','Миротворець','Peacemaker','2022','8.3',{},'Самовпевнений антигерой, готовий на все заради миру, отримує нове таємне урядове завдання.'],
 ['s17','series','planned','Пантеон','Pantheon','2022','8.3',{},'Дівчина отримує повідомлення від померлого батька, чию свідомість завантажили в хмару.'],
 ['s18','series','planned','Локі','Loki','2021','8.2',{},'Бог підступності потрапляє до Управління часових змін і мусить виправляти порушення в потоці часу.'],
 ['s19','series','planned','Повільні коні','Slow Horses','2022','8.2',{},'Агенти MI5, що провалили кар\'єру, відбувають заслання в Слау-Хаусі — і раз у раз потрапляють у справжні операції.'],
 ['s21','series','planned','Юнацтво','Adolescence','2025','8.1',{},'13-річного хлопця заарештовують за вбивство однокласниці, і родина намагається зрозуміти, як таке могло статися.'],
 ['s22','series','planned','Таємниця бункера','Silo','2023','8.1',{},'Тисячі людей живуть у глибокому підземному сховищі, не знаючи, хто його збудував і що насправді на поверхні.'],
 ['s23','series','planned','Джентльмени','The Gentlemen','2024','8.1',{},'Аристократ успадковує родовий маєток і дізнається, що на його землі працює наркоімперія.'],
 ['s25','series','planned','Гра в кальмара','Squid Game','2021','8.0',{},'Сотні людей у боргах грають у дитячі ігри за величезний приз, а програш у них означає смерть.'],
 ['s26','series','planned','Венздей','Wednesday','2022','8.0',{},'Венздей Аддамс вступає до академії «Невермор», розслідує серію вбивств і вчиться опановувати свої здібності.'],
 ['s27','series','planned','Сварка','Beef','2023','8.0',{},'Дрібна сутичка двох незнайомців на парковці переростає у ворожнечу, яка руйнує обидва їхні життя.'],
 ['s28','series','planned','Покерфейс','Poker Face','2023','7.9',{},'Жінка, яка безпомилково розпізнає брехню, мандрує Америкою й мимоволі розкриває вбивства.'],
 ['s30','series','planned','Білий лотос','The White Lotus','2021','7.9',{},'Гості й персонал розкішного курорту за тиждень відпочинку показують свої найгірші сторони.'],
 ['m1','movie','watched','Дюна: Частина друга','Dune: Part Two','2024','',{},'Пол Атрід об\'єднується з фрименами, щоб помститися за родину, і мусить обирати між коханням і долею всесвіту.'],
 ['m2','movie','watched','Оппенгеймер','Oppenheimer','2023','',{},'Історія фізика Роберта Оппенгеймера, який очолив створення атомної бомби, і того, чим це обернулося для нього самого.'],
 ['m3','movie','watched','Інтерстеллар','Interstellar','2014','',{},'Астронавти вирушають крізь червоточину шукати новий дім для людства, поки Земля повільно вмирає.'],
 ['m4','movie','planned','Той, хто біжить по лезу 2049','Blade Runner 2049','2017','',{},'Офіцер-реплікант К розкриває таємницю, здатну зруйнувати крихкий порядок між людьми й штучними людьми.'],
 ['m5','movie','planned','Сім самураїв','Seven Samurai','1954','',{},'Бідне село наймає сімох ронінів, щоб захиститися від бандитів, які щороку грабують урожай.'],
 ['n1','movie','planned','Wifelike','Wifelike','2022','',{},'Детектив, який втратив дружину, отримує штучну людину, створену за її подобою, і поступово відкриває темний бік цієї технології.'],
 ['n2','movie','planned','Любов зла','Shallow Hal','2001','',{},'Поверхового чоловіка гіпнотизують, і він починає бачити внутрішню красу людей — і закохується в дівчину, яку раніше не помітив би.'],
 ['n3','series','planned','Привіт, майбутнє!','Hello Tomorrow!','2023','6.3',{},'У ретрофутуристичній Америці харизматичний торговець продає людям ділянки на Місяці.'],
 ['n4','movie','planned','Земля майбутнього','Tomorrowland','2015','',{},'Дівчина-підліток і колишній юний винахідник шукають таємничий світ майбутнього, щоб урятувати Землю.'],
 ['n5','movie','planned','Екзистенція','eXistenZ','1999','',{},'Розробниця гри у віртуальну реальність тікає від замахувачів і разом з охоронцем занурюється у власну гру, де межа між світами стирається.'],
 ['n6','movie','planned','Король говорить!','The King\'s Speech','2010','',{},'Майбутній король Георг VI долає заїкання з допомогою незвичного логопеда напередодні Другої світової.'],
 ['n7','movie','planned','Неймовірна історія Острова троянд','Rose Island','2020','',{},'Італійський інженер 1968 року будує в морі власну платформу й проголошує її незалежною державою.'],
 ['n8','movie','planned','Звук металу','Sound of Metal','2019','',{},'Барабанщик металевого гурту раптово втрачає слух і мусить навчитися жити в новому для себе світі.'],
 ['n9','series','planned','Периферійні пристрої','The Peripheral','2022','',{},'Дівчина з американської глибинки тестує гарнітуру віртуальної реальності й опиняється в Лондоні майбутнього.'],
 ['n10','series','planned','Вічність','Forever','2014','',{},'Судмедексперт Генрі Морган не може померти: щоразу після смерті він оживає у воді й шукає розгадку свого безсмертя.'],
 ['n11','movie','planned','Тобі слід було піти','You Should Have Left','2020','',{},'Родина орендує сучасний будинок в Уельсі, але простір у ньому живе за власними зловісними правилами.'],
 ['n12','anime','planned','Повсякденне життя безсмертного короля','The Daily Life of the Immortal King','2020','',{},'Наймогутніший культиватор усіх часів хоче просто жити як звичайний школяр і ховає свою силу.'],
 ['n13','movie','planned','Чудова історія Генрі Шугара','The Wonderful Story of Henry Sugar','2023','',{},'Багатий гравець дізнається про техніку, яка дозволяє бачити без очей, і вирішує використати її в казино.'],
 ['n14','movie','planned','Експеримент «Офіс»','The Belko Experiment','2016','',{},'Співробітників офісу в Боготі замикають у будівлі й наказують убивати одне одного.'],
 ['n15','anime','planned','Чорна конюшина','Black Clover','2017','',{},'Хлопець без жодної магії у світі, де магія є в усіх, мріє стати Королем-чарівником.'],
 ['n16','movie','planned','Елізіум','Elysium','2013','',{},'У 2154 році багаті живуть на розкішній орбітальній станції, а чоловік із виснаженої Землі ризикує всім, щоб туди потрапити.'],
 ['n17','anime','planned','The Eminence in Shadow','The Eminence in Shadow','2022','',{},'Хлопець, одержимий мрією стати тіньовим володарем, перероджується в іншому світі й вигадує таємну організацію, яка виявляється справжньою.'],
 ['n18','series','planned','Лялечка','Dollface','2019','',{},'Після розриву з хлопцем дівчина намагається повернути подруг, яких закинула заради стосунків.'],
 ['n19','movie','planned','Друзі з відпустки','Vacation Friends','2021','',{},'Пара знайомиться на відпочинку з шаленими новими друзями, а згодом ті з\'являються на їхньому весіллі.'],
 ['n20','anime','planned','Видатні звірі','Beastars','2019','',{},'У школі антропоморфних тварин вовк Легосі бореться з хижими інстинктами після вбивства однокласника.'],
 ['n21','movie','planned','Таймер','TiMER','2009','',{},'У світі, де годинник на зап\'ясті відлічує час до зустрічі з коханням, таймер героїні досі порожній.'],
 ['n22','series','planned','Фундація','Foundation','2021','',{},'Математик передбачає падіння Галактичної імперії й створює Фундацію, щоб скоротити темні віки після неї.'],
 ['n23','movie','planned','Три тисячі років бажань','Three Thousand Years of Longing','2022','',{},'Дослідниця міфів у Стамбулі звільняє джина, і той розповідає їй історії свого довгого полону, пропонуючи три бажання.'],
 ['n24','movie','planned','Мільйонер із нетрів','Slumdog Millionaire','2008','',{},'Хлопець із нетрів Мумбаї крок за кроком виграє телевікторину, а відповіді йому підказує власне життя.'],
 ['n25','series','planned','Зло','Evil','2019','',{},'Психологиня-скептик разом зі священником і технарем розслідує випадки, які Церква підозрює як одержимість.'],
 ['n26','anime','planned','Далекий паладин','The Faraway Paladin','2021','',{},'Хлопчика виховують троє нежитів у руїнах міста, і він готується стати паладином.'],
 ['n27','series','planned','Рай','Paradise','2025','7.9',{},'Агент Секретної служби розслідує вбивство президента в місті-бункері, збудованому після катастрофи.'],
 ['n28','movie','planned','Прибуття','Arrival','2016','',{},'Лінгвістку запрошують розшифрувати мову інопланетян, що прибули на Землю, і це змінює її сприйняття часу.'],
 ['n29','series','planned','Екстраординарна','Extraordinary','2023','',{},'У світі, де кожен у 18 років отримує суперздібність, 25-річна Джен досі чекає на свою.'],
 ['n30','movie','planned','Містер К','Mr. K','2024','',{},'Мандрівний фокусник опиняється в готелі, з якого неможливо вийти, і що далі блукає, то дивнішим стає це місце.'],
 ['n31','movie','planned','Новітній заповіт','The Brand New Testament','2015','',{},'Бог живе в Брюсселі й знущається з людей, доки його донька не розсилає всім дати їхньої смерті.'],
 ['n32','anime','planned','Єдиноріг: Вічні воїни','Unicorn: Warriors Eternal','2023','',{},'Вічні воїни щоразу перероджуються в нових тілах, щоб знову захищати світ від темряви.'],
 ['n33','movie','planned','Все завжди і водночас','Everything Everywhere All at Once','2022','',{},'Власниця пральні дізнається, що лише вона може врятувати мультивсесвіт, перестрибуючи між своїми іншими життями.'],
 ['n34','movie','planned','Проєкт «Аве Марія»','Project Hail Mary','2026','',{},'Вчитель прокидається сам на космічному кораблі без пам\'яті й поступово розуміє, що від його місії залежить порятунок Землі.'],
 ['n35','anime','planned','Гачіакута','Gachiakuta','2025','',{},'Хлопця несправедливо звинувачують у вбивстві й скидають у Безодню, де він стає борцем із монстрами зі сміття.'],
 ['n36','anime','planned','Call Me Lord: Eerie Bailiff','Call Me Lord Eerie Bailiff','2026','',{},'Світ поглинула вічна ніч, а головний герой стає потойбічним приставом, який полює на нечисть.']
].map(([id,type,status,title,orig,year,imdb,x,overview]) => ({ id, type, status, title, orig, year, imdb, overview, ep:x.ep, total:x.total }));

// ПРАВИЛО: жодних російських фільмів чи серіалів.
const BANNED_IDS = ['s20','s24','s29'];
const isRussian = x => {
  const t = [x.origin_country, x.original_language, x.language, x.country, x.description].flat().filter(Boolean).join(' ');
  return /(^|\W)(RU|ru|Russian|Russia|рос)/.test(t);
};
let removed = store.get('lists.removed', []);
let items = (store.get('lists.items', null) || []).filter(i => !BANNED_IDS.includes(i.id) && !i.ru);
SEED.forEach(sd => { if (!items.some(i => i.id === sd.id) && !removed.includes(sd.id)) items.push(sd); });
if (!localStorage.getItem('lists.items')) store.set('lists.items', items);
// виправлення типів зі стартового списку (напр. «Синій самурай», «Непереможний» → аніме)
const PIN = { tvm: {"s1": 55138, "s2": 44458, "s3": 46562, "s4": 44933, "s5": 51112, "s6": 37196, "s7": 37336, "s8": 48945, "s9": 54198, "s10": 60920, "s11": 41428, "s12": 62357, "s13": 52341, "s14": 44778, "s15": 49041, "s16": 50603, "s17": 46656, "s18": 41007, "s19": 45039, "s21": 78570, "s22": 38052, "s23": 64992, "s25": 43687, "s26": 53647, "s27": 54285, "s28": 54128, "s30": 51394, "n3": 55121, "n9": 37781, "n10": 46, "n18": 34162, "n22": 35951, "n25": 40357, "n27": 75030, "n29": 54828, "n32": 51576, "a1": 69956, "a2": 64632, "a7": 53961}, wt: {"m1": "Dune: Part Two", "m2": "Oppenheimer (film)", "m3": "Interstellar (film)", "m4": "Blade Runner 2049", "m5": "Seven Samurai", "n1": "Wifelike", "n2": "Shallow Hal", "n4": "Tomorrowland (film)", "n5": "EXistenZ", "n6": "The King's Speech", "n7": "Rose Island (film)", "n8": "Sound of Metal", "n11": "You Should Have Left", "n13": "The Wonderful Story of Henry Sugar (film)", "n14": "The Belko Experiment", "n16": "Elysium (2013 film)", "n19": "Vacation Friends", "n21": "TiMER", "n23": "Three Thousand Years of Longing", "n24": "Slumdog Millionaire", "n28": "Arrival (film)", "n31": "The Brand New Testament", "n33": "Everything Everywhere All at Once", "n34": "Project Hail Mary (film)"}, tvmOnly: ["s5", "s6", "n32"] };
items.forEach(i => { if (PIN.tvm[i.id]) i.tvm = PIN.tvm[i.id]; if (PIN.wt[i.id]) i.wt = PIN.wt[i.id]; if (PIN.tvmOnly.includes(i.id)) i.tvmOnly = true; });
const TYPE_FIX = { s5: 'anime', s6: 'anime' };
const TITLE_FIX = {"a1": "Фрірен, що проводжає в останню путь", "s5": "Блакитноокий самурай", "s21": "Юнацтво", "s22": "Таємниця бункера", "s27": "Сварка", "n17": "The Eminence in Shadow"};
items.forEach(i => { if (TITLE_FIX[i.id] && i.title !== TITLE_FIX[i.id]) i.title = TITLE_FIX[i.id]; });
let typeFixed = [];
items.forEach(i => { if (TYPE_FIX[i.id] && i.type !== TYPE_FIX[i.id]) { i.type = TYPE_FIX[i.id]; typeFixed.push(i.id); } });
let meta = store.get('lists.meta', {});
if (store.get('lists.cachev', 0) < 4) { meta = {}; store.set('lists.meta', {}); store.set('lists.extras', {}); store.set('lists.cachev', 4); }
let ui = Object.assign({ type:'series', status:'planned' }, store.get('lists.ui', {}));
if (typeFixed.length) { typeFixed.forEach(id => { delete meta[id]; }); store.set('lists.meta', meta); const ex = store.get('lists.extras', {}); typeFixed.forEach(id => delete ex[id]); store.set('lists.extras', ex); store.set('lists.items', items); }
let tmdbKey = store.get('lists.tmdb', '');
items.forEach(i => { if (i.my) { i.pep = Math.ceil(i.my / 2); delete i.my; } });
const save = () => { store.set('lists.items', items); store.set('lists.ui', Object.assign({}, ui, { q: '' })); };
const saveMeta = () => store.set('lists.meta', meta);

/* ---------- джерела даних ---------- */
const getJSON = async (url, opts) => { const r = await fetch(url, opts); if (!r.ok) throw new Error(r.status); return r.json(); };
const yearOf = s => String(s||'').slice(0,4);
const plural = (n, one, few, many) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };


async function fromTMDB(it){
  const kind = it.type === 'movie' ? 'movie' : 'tv';
  const q = encodeURIComponent(it.orig || it.title);
  const base = `https://api.themoviedb.org/3/search/${kind}?api_key=${encodeURIComponent(tmdbKey)}&query=${q}&language=uk-UA`;
  const d = await getJSON(base + (it.year ? (kind==='movie' ? '&year=' : '&first_air_date_year=') + yearOf(it.year) : ''));
  let r = (d.results||[]).find(x => !isRussian(x));
  if (!r) { const d2 = await getJSON(base); r = (d2.results||[]).find(x => !isRussian(x)); }
  if (!r) return null;
  let overview = r.overview;
  if (!overview) { try { const en = await getJSON(`https://api.themoviedb.org/3/${kind}/${r.id}?api_key=${encodeURIComponent(tmdbKey)}&language=en-US`); overview = en.overview; } catch(e){} }
  return { poster: r.poster_path ? 'https://image.tmdb.org/t/p/w342' + r.poster_path : '', rating: r.vote_average ? r.vote_average.toFixed(1) : '', rsrc:'TMDB', overview, origFound: r.original_name || r.original_title, src:'TMDB', tmdbId: r.id, tmdbKind: kind };
}
const pickYear = (list, yr) => { const y = Number(yearOf(yr)); if (!y) return list[0]; return list.find(x => x.y === y) || list.find(x => Math.abs(x.y - y) <= 1) || list[0]; };
async function tvmazeShow(it){
  if (it.tvm) return getJSON('https://api.tvmaze.com/shows/' + it.tvm);
  const res = await getJSON('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(it.orig || it.title));
  const list = res.map(r => r.show).filter(sh => !isRussian({ language: sh.language, country: (sh.network||sh.webChannel||{}).country && (sh.network||sh.webChannel).country.code })).map(sh => Object.assign(sh, { y: Number(yearOf(sh.premiered)) }));
  if (!list.length) return null;
  const sh = pickYear(list, it.year); it.tvm = sh.id; save();
  return sh;
}
async function fromTVmaze(it){
  const s = await tvmazeShow(it); if (!s) return null;
  return { poster: s.image ? (s.image.medium || s.image.original).replace('http:','https:') : '', rating: s.rating && s.rating.average ? s.rating.average.toFixed(1) : '', rsrc:'TVmaze', overview: stripHtml(s.summary), genres: (s.genres||[]).join(', '), src:'TVmaze', tvmazeId: s.id };
}
async function anilistMedia(it, fields){
  if (it.ani) { const d = await getJSON('https://graphql.anilist.co', { method:'POST', headers:{'Content-Type':'application/json','Accept':'application/json'}, body: JSON.stringify({ query: `query($id:Int){Media(id:$id,type:ANIME){id startDate{year} ${fields}}}`, variables:{ id: it.ani } }) }); return d.data && d.data.Media; }
  const d = await getJSON('https://graphql.anilist.co', { method:'POST', headers:{'Content-Type':'application/json','Accept':'application/json'}, body: JSON.stringify({ query: `query($s:String){Page(perPage:10){media(search:$s,type:ANIME,sort:SEARCH_MATCH){id startDate{year} ${fields}}}}`, variables:{ s: it.orig || it.title } }) });
  const list = ((d.data && d.data.Page && d.data.Page.media) || []).map(m => Object.assign(m, { y: m.startDate && m.startDate.year }));
  if (!list.length) return null;
  const m = pickYear(list, it.year); it.ani = m.id; save();
  return m;
}
async function fromAniList(it){
  if (it.tvmOnly) return fromTVmaze(it);
  const m = await anilistMedia(it, 'coverImage{large} averageScore episodes genres description(asHtml:false)'); if (!m) return it.tvm ? fromTVmaze(it) : null;
  return { poster: m.coverImage && m.coverImage.large || '', rating: m.averageScore ? (m.averageScore/10).toFixed(1) : '', rsrc:'AniList', overview: stripHtml(m.description), episodes: m.episodes, genres:(m.genres||[]).join(', '), src:'AniList', anilistId: m.id };
}
async function wikiByTitle(title){
  const d = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&titles=${encodeURIComponent(title)}&prop=extracts|pageimages&exintro=1&explaintext=1&exsentences=3&piprop=thumbnail|name&pithumbsize=500&pilicense=any`);
  const p = d.query && d.query.pages && Object.values(d.query.pages)[0];
  if (!p || 'missing' in p) return null;
  return { poster: p.thumbnail ? p.thumbnail.source : '', overview: p.extract || '', src:'Вікіпедія', wikiTitle: p.title, pageImage: p.pageimage || '' };
}
async function fromWiki(lang, q){
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=1&gsrsearch=${encodeURIComponent(q)}&prop=extracts|pageimages&exintro=1&explaintext=1&exsentences=3&piprop=thumbnail&pithumbsize=500&pilicense=any`;
  const d = await getJSON(url);
  const p = d.query && d.query.pages && Object.values(d.query.pages)[0];
  if (!p) return null;
  return { poster: p.thumbnail ? p.thumbnail.source : '', overview: p.extract || '', src:'Вікіпедія', wikiTitle: p.title };
}
async function loadMeta(it, force){
  if (!force && meta[it.id] && meta[it.id].t > Date.now() - 1000*60*60*24*14) return meta[it.id];
  let m = null;
  try {
    if (tmdbKey) m = await fromTMDB(it);
    else if (it.type === 'series' || it.tvmOnly) m = await fromTVmaze(it);
    else if (it.type === 'anime') m = await fromAniList(it);
    else m = (it.wt && await wikiByTitle(it.wt)) || await fromWiki('en', `${it.orig || it.title} ${yearOf(it.year)} film`);
  } catch(e) { m = null; }
  if ((!m || !m.poster) && it.type !== 'anime' && !it.wt) {
    try { const w = await fromWiki('en', `${it.orig || it.title} ${yearOf(it.year)} ${it.type==='movie'?'film':'TV series'}`); if (w && w.poster) m = Object.assign({}, w, m || {}, { poster: w.poster }); } catch(e){}
  }
  if (!it.overview && !(m && m.overview && m.src==='TMDB')) {
    try { const uk = await fromWiki('uk', `${it.title} ${yearOf(it.year)} ${it.type==='movie'?'фільм':'серіал'}`); if (uk && uk.overview) m = Object.assign(m || {}, { ukOverview: uk.overview }); } catch(e){}
  }
  if (!m) return meta[it.id] || null;
  m.t = Date.now();
  meta[it.id] = m; saveMeta();
  return m;
}
// черга, щоб не засипати API запитами
let queue = [], busy = 0;
function want(it){ if (meta[it.id] && meta[it.id].t > Date.now() - 1000*60*60*24*14) return; if (!queue.includes(it)) queue.push(it); pump(); }
function pump(){ while (busy < 3 && queue.length){ const it = queue.shift(); busy++; loadMeta(it).then(() => { busy--; paintPoster(it); pump(); if ($('#ov').dataset.id === it.id) openSheet(it.id); }); } }

/* ---------- рендер ---------- */
const ratingOf = it => { const m = meta[it.id]; if (it.imdb) return { v: it.imdb, s:'IMDb' }; if (m && m.rating) return { v: m.rating, s: m.rsrc }; return { v:'—', s:'' }; };
function posterHTML(it, big){
  const m = meta[it.id];
  return `<span class="poster" style="background:${tint(it.id)}${big?';font-size:34px':''}" data-p="${esc(it.id)}">${esc(initials(it.title))}${m && m.poster ? `<img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(m.poster)}" data-ok data-rm>` : ''}</span>`;
}
function paintPoster(it){
  const m = meta[it.id]; if (!m || !m.poster) return;
  document.querySelectorAll(`[data-p="${CSS.escape(it.id)}"]`).forEach(el => { if (!el.querySelector('img')) el.insertAdjacentHTML('beforeend', `<img alt="" referrerpolicy="no-referrer" src="${esc(m.poster)}" data-ok data-rm>`); });
  document.querySelectorAll(`[data-r="${CSS.escape(it.id)}"]`).forEach(el => { el.innerHTML = STAR + esc(ratingOf(it).v) + (it.status === 'watched' && it.pep ? `<span class="mine" title="Мій рейтинг"><span class="peps">${'🌶️'.repeat(Math.min(it.pep, 4)) + (it.pep === 5 ? '🔥' : '')}</span></span>` : ''); });
}
const TYPE_ICON = (() => { const sv = d => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`; return {
  movie: sv('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>'),
  series: sv('<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="m8 3 4 4 4-4"/>'),
  anime: sv('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>') }; })();
function render(){
  $('#types').innerHTML = [['movie','Фільми'],['series','Серіали'],['anime','Аніме']].map(([k,l]) => `<button aria-pressed="${ui.type===k}" data-type="${k}">${TYPE_ICON[k]}<span>${l}</span></button>`).join('');
  const ofType = items.filter(i => i.type === ui.type);
  const nTrash = ofType.filter(i => i.status === 'trash').length;
  if (ui.status === 'trash' && !nTrash) ui.status = 'watched';
  $('#statuses').innerHTML = ['watching','planned','watched'].concat(nTrash ? ['trash'] : []).map(k => `<button aria-pressed="${ui.status===k}" data-status="${k}"${k === 'trash' ? ' class="trash" aria-label="Розчарування ' + nTrash + '"' : ''}>${k === 'trash' ? TRASH : LABEL[k]} ${ofType.filter(i=>i.status===k).length}</button>`).join('');
  let shown = ofType.filter(i => i.status === ui.status);
  const q = (ui.q || '').trim().toLowerCase();
  if (q) shown = shown.filter(i => (i.title + ' ' + (i.orig || '')).toLowerCase().includes(q));
  if (ui.genre) shown = shown.filter(i => ((meta[i.id] || {}).g || []).includes(ui.genre));
  if (ui.short) shown = shown.filter(i => { const rt = (meta[i.id] || {}).rt || 0; return rt > 0 && (i.type === 'movie' ? rt <= 95 : rt <= 30); });
  const num = v => parseFloat(String(v).replace(',', '.')) || 0, idx = new Map(items.map((x, n) => [x.id, n]));
  const SORTS = { added: (a, b) => idx.get(a.id) - idx.get(b.id), title: (a, b) => a.title.localeCompare(b.title, 'uk'), year: (a, b) => num(b.year) - num(a.year),
    rating: (a, b) => num(ratingOf(b).v) - num(ratingOf(a).v), pep: (a, b) => (b.pep || 0) - (a.pep || 0), watchedAt: (a, b) => (b.watchedAt || 0) - (a.watchedAt || 0) };
  shown.sort(SORTS[ui.sort] || SORTS.added);
  $('#grid').innerHTML = shown.map(it => `
    <div class="item">
      <button class="open" data-open="${esc(it.id)}" aria-label="${esc(it.title)}, рейтинг ${esc(ratingOf(it).v)}">${posterHTML(it)}<span class="ttl">${esc(it.title)}</span><span class="rt" data-r="${esc(it.id)}">${STAR}${esc(ratingOf(it).v)}${it.status === 'watched' && it.pep ? `<span class="mine" title="Мій рейтинг"><span class="peps">${'🌶️'.repeat(Math.min(it.pep, 4)) + (it.pep === 5 ? '🔥' : '')}</span></span>` : ''}</span><span class="gn" data-g="${esc(it.id)}">${esc(((meta[it.id] || {}).g || []).join(' · '))}</span></button>
      <button class="check" data-check="${esc(it.id)}" aria-pressed="${it.status==='watched'}" aria-label="${it.status==='watched' ? 'Повернути з переглянутих' : 'Позначити переглянутим'}">${CHECK}</button>
    </div>`).join('');
  $('#empty').hidden = shown.length > 0;
  $('#empty').textContent = (q || ui.genre || ui.short) ? 'Нічого не знайдено — зміни фільтр' : 'Тут поки порожньо';
  renderTools(); renderCols(); ofType.forEach(wantFacts);
  $('#foot').innerHTML = tmdbKey
    ? 'Дані: <a href="https://www.themoviedb.org" rel="noopener">TMDB</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.'
    : 'Дані: <a href="https://www.tvmaze.com" rel="noopener">TVmaze</a>, <a href="https://anilist.co" rel="noopener">AniList</a>, <a href="https://www.wikipedia.org" rel="noopener">Вікіпедія</a>. Для описів українською й кращих постерів додай ключ TMDB у налаштуваннях на Головній (⚙).';
  shown.forEach(want);
}


/* ---------- пошук, сортування, жанри ---------- */
function renderTools(){
  const ofType = items.filter(i => i.type === ui.type), cnt = {};
  ofType.forEach(i => ((meta[i.id] || {}).g || []).forEach(g => cnt[g] = (cnt[g] || 0) + 1));
  const gs = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
  if (ui.genre && !gs.includes(ui.genre)) gs.unshift(ui.genre);
  const html = `<button aria-pressed="${!ui.genre && !ui.short}" data-genre="">Усі</button><button aria-pressed="${!!ui.short}" data-short>⏱ ${ui.type === 'movie' ? 'До 1,5 год' : 'Серії до 30 хв'}</button>` + gs.map(g => `<button aria-pressed="${ui.genre === g}" data-genre="${esc(g)}">${esc(g)}</button>`).join('');
  if ($('#genres').innerHTML !== html) $('#genres').innerHTML = html;
  if ($('#sort').value !== (ui.sort || 'added')) $('#sort').value = ui.sort || 'added';
}
$('#q').addEventListener('input', e => { ui.q = e.target.value; $('#qx').hidden = !ui.q; render(); });
$('#qx').onclick = () => { ui.q = ''; $('#q').value = ''; $('#qx').hidden = true; render(); $('#q').focus(); };
$('#sort').addEventListener('change', e => { ui.sort = e.target.value; save(); render(); });
$('#genres').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.short !== undefined) ui.short = !ui.short; else { ui.genre = ui.genre === b.dataset.genre ? '' : b.dataset.genre; if (!b.dataset.genre) ui.short = false; }
  save(); render(); });


/* ---------- свайпи та контекстне меню на постерах ---------- */
let gest = null, suppressClick = 0;
const LP_MS = 450, SW_MIN = 80;
$('#grid').addEventListener('pointerdown', e => {
  const open = e.target.closest('.open'); if (!open || e.button > 0) return;
  const item = open.closest('.item');
  gest = { item, id: open.dataset.open, x0: e.clientX, y0: e.clientY, dx: 0, mode: '', pid: e.pointerId };
  gest.lp = setTimeout(() => { if (gest && !gest.mode) { gest.mode = 'menu'; suppressClick = Date.now(); if (navigator.vibrate) try { navigator.vibrate(12); } catch(_){}; openMenu(gest.item, gest.id); } }, LP_MS);
});
addEventListener('pointermove', e => {
  const g = gest; if (!g || e.pointerId !== g.pid || g.mode === 'menu') return;
  const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
  if (!g.mode) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { clearTimeout(g.lp); gest = null; return; }
    if (Math.abs(dx) > 10) { clearTimeout(g.lp); g.mode = 'swipe'; g.item.classList.add('swiping'); ensureSwipeBg(g.item, g.id); }
  }
  if (g.mode === 'swipe') {
    g.dx = dx; const lim = 140, v = Math.sign(dx) * (Math.abs(dx) < lim ? Math.abs(dx) : lim + (Math.abs(dx) - lim) * 0.25);
    g.item.style.setProperty('--dx', v + 'px');
    g.item.classList.toggle('sw-left', dx < 0); g.item.classList.toggle('sw-right', dx > 0);
    const armed = Math.abs(dx) > SW_MIN;
    if (armed !== g.armed) { g.armed = armed; g.item.classList.toggle('sw-armed', armed); if (armed && navigator.vibrate) try { navigator.vibrate(6); } catch(_){} }
  }
});
function endGest(e){
  const g = gest; if (!g || (e && e.pointerId !== g.pid)) return; gest = null; clearTimeout(g.lp);
  if (g.mode !== 'swipe') return;
  suppressClick = Date.now();
  g.item.classList.remove('swiping', 'sw-armed'); g.item.style.setProperty('--dx', '0px');
  setTimeout(() => g.item.classList.remove('sw-left', 'sw-right'), 350);
  if (Math.abs(g.dx) > SW_MIN) {
    const it = items.find(i => i.id === g.id); if (!it) return;
    setTimeout(() => {
      if (g.dx < 0) { if (it.status === 'watched') unwatch(it.id); else setStatus(it.id, 'watched'); }
      else setStatus(it.id, it.status === 'watching' ? 'planned' : 'watching');
    }, 180);
  }
}
addEventListener('pointerup', endGest); addEventListener('pointercancel', e => { if (gest && gest.mode === 'swipe') endGest(e); else if (gest) { clearTimeout(gest.lp); gest = null; } });
document.addEventListener('click', e => { if (Date.now() - suppressClick < 450 && e.target.closest('#grid')) { e.preventDefault(); e.stopPropagation(); } }, true);
$('#grid').addEventListener('contextmenu', e => {
  const open = e.target.closest('.open'); if (!open) return; e.preventDefault();
  /* Android/Chrome скасовують дотик при довгому утриманні й шлють contextmenu — відкриваємо меню за ним */
  if (document.querySelector('.ctx') || (gest && gest.mode === 'swipe')) return;
  if (gest) { clearTimeout(gest.lp); gest = null; }
  suppressClick = Date.now(); openMenu(open.closest('.item'), open.dataset.open);
});
function ensureSwipeBg(item, id){
  if (item.querySelector('.swbg')) return;
  const it = items.find(i => i.id === id);
  const left = it && it.status === 'watched' ? 'Повернути' : 'Переглянуто', right = it && it.status === 'watching' ? 'У плани' : 'Дивлюся';
  item.insertAdjacentHTML('afterbegin', `<div class="swbg" aria-hidden="true"><span class="swr">▶︎<b>${right}</b></span><span class="swl">${CHECK}<b>${left}</b></span></div>`);
}

function openMenu(item, id){
  const it = items.find(i => i.id === id); if (!it) return;
  closeMenu();
  const r = item.getBoundingClientRect();
  const m = document.createElement('div'); m.className = 'ctx'; m.setAttribute('role', 'menu');
  const opt = (k, label, icon, extra='') => `<button role="menuitem" data-m="${k}" ${extra}>${label}<span>${icon}</span></button>`;
  m.innerHTML = `<div class="ctx-bg" data-m="x"></div>
    <div class="ctx-lift" style="left:${r.left}px;top:${r.top}px;width:${r.width}px">${item.querySelector('.poster').outerHTML}</div>
    <div class="ctx-menu">
      ${opt('watching', 'Дивлюся', it.status === 'watching' ? '✓' : '▶︎')}
      ${opt('planned', 'Планую', it.status === 'planned' ? '✓' : '＋')}
      ${opt('watched', 'Переглянуто', it.status === 'watched' ? '✓' : '◉')}
      ${it.status === 'trash' ? opt('untrash', 'Повернути з розчарувань', '↩︎') : opt('trash', 'Розчарування', TRASH)}
      <i></i>
      ${opt('open', 'Відкрити картку', '›')}
      ${opt('share', 'Поділитися', '↗')}
      <i></i>
      ${opt('del', 'Видалити', '🗑', 'class="danger"')}
    </div>`;
  document.body.appendChild(m);
  const menu = m.querySelector('.ctx-menu'), mh = menu.offsetHeight, mw = menu.offsetWidth;
  const below = r.bottom + 12 + mh < innerHeight - 90;
  const left = Math.min(Math.max(12, r.left), innerWidth - mw - 12);
  menu.style.left = left + 'px';
  menu.style.top = (below ? r.bottom + 12 : Math.max(12, r.top - mh - 12)) + 'px';
  menu.style.transformOrigin = `${r.left + r.width / 2 - left}px ${below ? 0 : mh}px`;
  requestAnimationFrame(() => m.classList.add('on'));
  const openedAt = Date.now();
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-m]'); if (!b) return; const k = b.dataset.m;
    if (Date.now() - openedAt < 500) return;   /* «натискання» від того самого пальця, що відкрив меню */
    closeMenu();
    if (k === 'x') return;
    if (['watching', 'planned', 'watched', 'trash'].includes(k)) { if (it.status !== k) setStatus(id, k); }
    else if (k === 'untrash') untrash(id);
    else if (k === 'open') openSheet(id);
    else if (k === 'share') shareItem(it);
    else if (k === 'del') { undoSnap = JSON.stringify(items); items = items.filter(i => i.id !== id); removed.push(id); store.set('lists.removed', removed); save(); render(); toast(`«${it.title}» видалено`); }
  });
}
function closeMenu(){ const m = document.querySelector('.ctx'); if (!m) return; m.classList.remove('on'); m.classList.add('off'); setTimeout(() => m.remove(), 260); }
addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
async function shareItem(it){
  undoSnap = null;
  const y = yearOf(it.year), text = `${it.title}${it.orig && it.orig !== it.title ? ' / ' + it.orig : ''}${y ? ' (' + y + ')' : ''}${it.pep === 5 ? ' — це вогонь 🔥' : it.pep ? ' — ' + '🌶️'.repeat(it.pep) : ''}. Раджу подивитися!`;
  try { if (navigator.share) { await navigator.share({ title: it.title, text }); return; } } catch(e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Скопійовано — встав у месенджер'); } catch(e) { toast(text); }
}

/* ---------- статуси та скасування ---------- */
let undoSnap = null, toastT;
function toast(text){ $('#toastText').textContent = text; $('#toastUndo').hidden = !undoSnap; $('#toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('#toast').hidden = true, 4500); }
function setStatus(id, next, ep){
  const it = items.find(i => i.id === id); if (!it) return;
  undoSnap = JSON.stringify(items);
  if (next === 'watched' && it.status !== 'watched') { it.prev = it.status; it.watchedAt = Date.now(); }
  if (next === 'trash' && it.status !== 'trash') { it.prevT = it.status; it.trashedAt = Date.now(); }
  if (next !== 'trash') delete it.trashedAt;
  it.status = next; if (ep != null) it.ep = ep;
  save(); render(); toast(`«${it.title}» → ${LABEL[next]}`); window.TyuSound && TyuSound.play('click');
  if (!$('#ov').hidden && $('#ov').dataset.id === id) openSheet(id);
}
const untrash = id => { const it = items.find(i => i.id === id); setStatus(id, it.prevT && it.prevT !== 'trash' ? it.prevT : 'planned'); };
const unwatch = id => { const it = items.find(i => i.id === id); setStatus(id, it.prev && it.prev !== 'watched' ? it.prev : 'planned'); };
$('#toastUndo').onclick = () => { if (undoSnap) { items = JSON.parse(undoSnap); undoSnap = null; save(); render(); if (!$('#ov').hidden && $('#ov').dataset.id) openSheet($('#ov').dataset.id); } $('#toast').hidden = true; };


/* ---------- кадри та актори ---------- */
const extrasCache = store.get('lists.extras', {});
const WD = 'https://www.wikidata.org/w/api.php?format=json&origin=*&';
const fp = (file, w) => 'https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(file) + '?width=' + w;
async function wikidataFilm(title){
  const d = await getJSON(WD + 'action=wbgetentities&sites=enwiki&props=claims&titles=' + encodeURIComponent(title));
  return Object.values(d.entities || {})[0] || null;
}
async function movieExtras(it){
  const m = meta[it.id] || {};
  let title = it.wt || m.wikiTitle;
  if (!title) { const w = await fromWiki('en', `${it.orig || it.title} ${yearOf(it.year)} film`); title = w && w.wikiTitle; }
  if (!title) return { shots: [], cast: [] };
  const shots = [], cast = [];
  // 1) кадри з трейлера (YouTube ID з Вікіданих, P1651)
  let ent = null;
  try { ent = await wikidataFilm(title); } catch(e) {}
  const claims = (ent && ent.claims) || {};
  const yt = ((claims.P1651 || [])[0] || {}).mainsnak;
  const ytId = yt && yt.datavalue && yt.datavalue.value;
  if (ytId) ['hq1', 'hq2', 'hq3', 'hqdefault'].forEach(k => shots.push({ thumb: `https://i.ytimg.com/vi/${ytId}/${k}.jpg`, full: `https://i.ytimg.com/vi/${ytId}/${k === 'hqdefault' ? 'maxresdefault' : k}.jpg`, src: 'трейлер' }));
  // 2) кадри зі статті Вікіпедії (крім постера, логотипів і svg)
  try {
    const d = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&generator=images&gimlimit=40&prop=imageinfo&iiprop=url|size&iiurlwidth=900&titles=${encodeURIComponent(title)}`);
    const poster = (m.pageImage || '').toLowerCase().replace(/_/g, ' ');
    Object.values((d.query || {}).pages || {}).forEach(p => {
      const ii = p.imageinfo && p.imageinfo[0]; if (!ii) return;
      const name = p.title.replace(/^File:/, '').toLowerCase();
      if (!/\.(jpe?g|png|webp)$/.test(name) || /poster|logo|icon|flag|symbol|commons-|wiki|question_book|signature/.test(name) || (poster && name === poster)) return;
      if ((ii.width || 0) < 300 || (ii.width || 0) < (ii.height || 0)) return; // кадри горизонтальні
      shots.push({ thumb: ii.thumburl || ii.url, full: ii.url, src: 'Вікіпедія' });
    });
  } catch(e) {}
  // 3) актори з Вікіданих (P161) з ролями (P453) і фото (P18)
  try {
    const cl = (claims.P161 || []).slice(0, 8);
    const actorIds = cl.map(c => c.mainsnak.datavalue && c.mainsnak.datavalue.value.id).filter(Boolean);
    const roleIds = cl.map(c => (((c.qualifiers || {}).P453 || [])[0] || {}).datavalue).map(v => v && v.value.id);
    const ids = actorIds.concat(roleIds.filter(Boolean));
    if (ids.length) {
      const l = await getJSON(WD + 'action=wbgetentities&props=labels|claims&languages=uk|en&ids=' + ids.join('|'));
      const lab = q => { const e = l.entities[q]; const lb = e && e.labels && (e.labels.uk || e.labels.en); return lb ? lb.value : ''; };
      actorIds.forEach((q, i) => {
        const e = l.entities[q]; const img = e && e.claims && e.claims.P18 && e.claims.P18[0].mainsnak.datavalue;
        cast.push({ name: lab(q), role: roleIds[i] ? lab(roleIds[i]) : '', photo: img ? fp(img.value, 120) : '' });
      });
    }
  } catch(e) {}
  return { shots: shots.slice(0, 10), cast: cast.filter(a => a.name) };
}
async function loadExtras(it){
  const c = extrasCache[it.id];
  if (c && c.t > Date.now() - 1000*60*60*24*30 && (c.shots.length || c.cast.length)) return c;
  let shots = [], cast = [];
  try {
    if (it.type === 'movie') {
      ({ shots, cast } = await movieExtras(it));
    } else if (it.type === 'series' || it.tvmOnly) {
      const sh = await tvmazeShow(it);
      if (sh) {
        const [im, cr] = await Promise.all([getJSON(`https://api.tvmaze.com/shows/${sh.id}/images`), getJSON(`https://api.tvmaze.com/shows/${sh.id}/cast`)]);
        const pick = im.filter(x => x.type === 'background').concat(im.filter(x => x.type === 'banner'));
        shots = pick.slice(0, 8).map(x => { const r = x.resolutions || {}; const u = (r.medium || r.original || {}).url || ''; return { thumb: u.replace('http:','https:'), full: ((r.original || r.medium || {}).url || u).replace('http:','https:') }; }).filter(x => x.thumb);
        cast = cr.slice(0, 8).map(a => ({ name: a.person.name, role: a.character && a.character.name || '', photo: a.person.image ? a.person.image.medium.replace('http:','https:') : '' }));
      }
    } else {
      const md = await anilistMedia(it, 'bannerImage streamingEpisodes{thumbnail} characters(sort:[ROLE,RELEVANCE],perPage:8){edges{node{name{full}} voiceActors(language:JAPANESE,sort:RELEVANCE){name{full} image{medium}}}}');
      if (md) {
        shots = [md.bannerImage].filter(Boolean).concat((md.streamingEpisodes || []).map(e => e.thumbnail)).filter(Boolean).slice(0, 8).map(u => ({ thumb: u, full: u }));
        cast = (md.characters.edges || []).map(e => { const va = e.voiceActors && e.voiceActors[0]; return { name: va ? va.name.full : e.node.name.full, role: va ? 'озвучує ' + e.node.name.full : '', photo: va && va.image ? va.image.medium : '' }; });
      }
      if (!shots.length && it.tvm) {
        const im = await getJSON(`https://api.tvmaze.com/shows/${it.tvm}/images`);
        shots = im.filter(x => x.type === 'background').slice(0, 8).map(x => { const r = x.resolutions || {}; const u = (r.medium || r.original || {}).url || ''; return { thumb: u.replace('http:','https:'), full: ((r.original || {}).url || u).replace('http:','https:') }; }).filter(x => x.thumb);
      }
    }
    // якщо є ключ TMDB — додаємо його кадри (найкращі за якістю) на початок
    if (tmdbKey) {
      try {
        const r = await fromTMDB(it);
        if (r && r.tmdbId) {
          const im = await getJSON(`https://api.themoviedb.org/3/${r.tmdbKind}/${r.tmdbId}/images?api_key=${encodeURIComponent(tmdbKey)}&include_image_language=null`);
          const t = (im.backdrops || []).slice(0, 8).map(b => ({ thumb: 'https://image.tmdb.org/t/p/w780' + b.file_path, full: 'https://image.tmdb.org/t/p/w1280' + b.file_path }));
          shots = t.concat(shots);
        }
      } catch(e) {}
    }
  } catch(e) {}
  const res = { shots, cast, note: '', t: Date.now() };
  extrasCache[it.id] = res; store.set('lists.extras', extrasCache);
  return res;
}
function extrasHTML(x){
  if (!x) return '<div class="box" style="min-height:120px"><h3>Кадри та актори</h3><p class="hint">Завантажую…</p></div>';
  let h = '';
  if (x.shots.length) h += `<div><div class="lbl" style="padding:0 4px 8px">Кадри</div><div class="shots">${x.shots.map((sh, i) => `<button data-shot="${i}" aria-label="Кадр ${i+1}"><img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(sh.thumb)}" data-minw="200" data-rmp></button>`).join('')}</div></div>`;
  else if (x.note) h += `<p class="hint" style="padding:0 4px;margin:0">${esc(x.note)}</p>`;
  if (x.cast.length) h += `<div class="box"><h3>Актори</h3><div class="cast">${x.cast.map(a => `<div class="actor"><span class="ph">${a.photo ? `<img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(a.photo)}" data-rm>` : esc(initials(a.name))}</span><span><b>${esc(a.name)}</b>${a.role ? `<small>${esc(a.role)}</small>` : ''}</span></div>`).join('')}</div></div>`;
  return h || '<p class="hint" style="padding:0 4px;margin:0">Кадрів і акторів для цієї назви не знайшлося.</p>';
}

/* ---------- жанри й тривалість (для фільтрів і майстра на головній) ---------- */
const GENRE_MAP = [
  [/драм|drama/i,'Драма'],[/комед|comedy|sitcom/i,'Комедія'],[/фантаст|science.?fiction|sci.?fi/i,'Фантастика'],[/фентез|fantasy/i,'Фентезі'],
  [/жах|horror/i,'Жахи'],[/трилер|thriller|suspense/i,'Трилер'],[/кримін|crime|gangster/i,'Кримінал'],[/детект|mystery|neo-noir|noir/i,'Детектив'],
  [/мелодрам|романт|romance|romantic/i,'Мелодрама'],[/пригод|adventure/i,'Пригоди'],[/бойовик|action|martial/i,'Бойовик'],[/аніма|мульт|animat/i,'Анімація'],
  [/сімей|family|children/i,'Сімейний'],[/документ|documentary/i,'Документальний'],[/істори|history|historical|period/i,'Історичний'],[/воєн|війн|war\b|military/i,'Воєнний'],
  [/біограф|biograph/i,'Біографічний'],[/музич|мюзикл|music/i,'Музичний'],[/спорт|sport/i,'Спорт'],[/повсякден|slice of life/i,'Повсякдення'],
  [/надприрод|supernatural/i,'Надприродне'],[/психолог|psycholog/i,'Психологічний'],[/меха|mecha/i,'Меха'],[/вестерн|western/i,'Вестерн'],[/сатир|satire|black comedy/i,'Сатира']
];
const normGenres = list => { const out = new Set(); (list || []).forEach(g => GENRE_MAP.forEach(([re, n]) => { if (re.test(g)) out.add(n); })); return [...out]; };
const TMDB_G = {28:'Бойовик',12:'Пригоди',16:'Анімація',35:'Комедія',80:'Кримінал',99:'Документальний',18:'Драма',10751:'Сімейний',14:'Фентезі',36:'Історичний',27:'Жахи',10402:'Музичний',9648:'Детектив',10749:'Мелодрама',878:'Фантастика',53:'Трилер',10752:'Воєнний',37:'Вестерн',10759:'Пригоди',10765:'Фантастика',10768:'Воєнний'};
const FX = 3;
async function loadFacts(it){
  let g = [], rt = 0, dir = [], col = null;
  if (tmdbKey) {
    const r = await fromTMDB(it);
    if (r && r.tmdbId) {
      const d = await getJSON(`https://api.themoviedb.org/3/${r.tmdbKind}/${r.tmdbId}?api_key=${encodeURIComponent(tmdbKey)}&language=uk-UA${r.tmdbKind === 'movie' ? '&append_to_response=credits' : ''}`);
      g = (d.genres || []).map(x => TMDB_G[x.id] || x.name); rt = d.runtime || (d.episode_run_time || [])[0] || 0;
      if (d.belongs_to_collection) col = { k: 'tc:' + d.belongs_to_collection.id, n: d.belongs_to_collection.name.replace(/\s*[-–—]?\s*(Collection|колекція|Колекція)$/i, '') };
      if (d.credits) dir = (d.credits.crew || []).filter(c => c.job === 'Director').slice(0, 2).map(c => ({ k: 'tp:' + c.id, n: c.name }));
    }
  }
  if (it.type === 'series' || it.tvmOnly) { if (!g.length || !rt) { const s = await tvmazeShow(it); if (s) { if (!g.length) g = normGenres(s.genres); rt = rt || s.averageRuntime || s.runtime || 0; } } }
  else if (it.type === 'anime') { if (!g.length || !rt) { const m = await anilistMedia(it, 'genres duration'); if (m) { if (!g.length) g = normGenres(m.genres); rt = rt || m.duration || 0; } } }
  else if (!g.length || !rt || !dir.length) {
    let title = it.wt || (meta[it.id] || {}).wikiTitle;
    if (!title) { const w = await fromWiki('en', `${it.orig || it.title} ${yearOf(it.year)} film`); title = w && w.wikiTitle; }
    if (title) {
      const ent = await wikidataFilm(title); const cl = (ent && ent.claims) || {};
      const qid = c => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value.id;
      const dur = ((cl.P2047 || [])[0] || {}).mainsnak; if (!rt && dur && dur.datavalue) rt = Math.round(Math.abs(Number(dur.datavalue.value.amount)));
      const gIds = g.length ? [] : (cl.P136 || []).map(qid).filter(Boolean).slice(0, 12);
      const dIds = dir.length ? [] : (cl.P57 || []).map(qid).filter(Boolean).slice(0, 2);
      const sIds = col ? [] : (cl.P179 || []).map(qid).filter(Boolean).slice(0, 1);
      const ids = gIds.concat(dIds, sIds);
      if (ids.length) {
        const l = await getJSON(WD + 'action=wbgetentities&props=labels&languages=uk|en&ids=' + ids.join('|'));
        const lab = q => { const e = (l.entities || {})[q]; const lb = e && e.labels && (e.labels.uk || e.labels.en); return lb ? lb.value : ''; };
        if (gIds.length) g = normGenres(gIds.flatMap(q => { const e = (l.entities || {})[q] || {}; return [e.labels && e.labels.uk && e.labels.uk.value, e.labels && e.labels.en && e.labels.en.value]; }).filter(Boolean));
        if (dIds.length) dir = dIds.map(q => ({ k: 'wd:' + q, n: lab(q) })).filter(d => d.n);
        if (sIds.length && lab(sIds[0])) col = { k: 'wd:' + sIds[0], n: lab(sIds[0]).replace(/\s*\((кіно)?серія фільмів\)|\s*film series$/i, '') };
      }
      if (!it.wt) { it.wt = title; save(); }
    }
  }
  if (it.type === 'anime' && !g.includes('Анімація')) g.push('Анімація');
  meta[it.id] = Object.assign(meta[it.id] || { t: 0 }, { g: normGenres(g).length ? normGenres(g) : g, rt: rt || 0, dir, col, fx: FX });
  saveMeta();
}

const genreChips = it => { const g = (meta[it.id] || {}).g || []; return g.length ? g.map(x => `<button data-gf="${esc(x)}">${esc(x)}</button>`).join('') : ((meta[it.id] || {}).fx >= 2 ? '' : '<span class="gload">Жанри завантажуються…</span>'); };
function paintGenres(id){
  const it = items.find(i => i.id === id); if (!it) return;
  const g = ((meta[id] || {}).g || []).join(' · ');
  document.querySelectorAll(`[data-g="${CSS.escape(id)}"]`).forEach(el => { el.textContent = g; });
  if ($('#ov').dataset.id === id && $('#sgen')) $('#sgen').innerHTML = genreChips(it);
}
const fq = []; let fBusy = 0, fT;
function wantFacts(it){ const m = meta[it.id]; if ((m && m.fx === FX) || fq.includes(it)) return; fq.push(it); pumpFacts(); }
function pumpFacts(){
  while (fBusy < 2 && fq.length) { const it = fq.shift(); fBusy++;
    loadFacts(it).catch(() => { meta[it.id] = Object.assign(meta[it.id] || { t: 0 }, { fx: FX, g: (meta[it.id] || {}).g || [] }); saveMeta(); }).then(() => paintGenres(it.id))
      .finally(() => { fBusy--; clearTimeout(fT); fT = setTimeout(() => (ui.genre || ui.short) ? render() : (renderTools(), renderCols()), 400); pumpFacts(); }); }
}

/* ---------- трейлер, схожі, де дивитися ---------- */
const moreCache = store.get('lists.more', {});
async function loadMore(it){
  const c = moreCache[it.id]; if (c && c.t > Date.now() - 1000*60*60*24*7) return c;
  const res = { trailer: '', similar: [], providers: [], provLink: '', t: Date.now() };
  try {
    if (tmdbKey) {
      const r = await fromTMDB(it);
      if (r && r.tmdbId) {
        const base = `https://api.themoviedb.org/3/${r.tmdbKind}/${r.tmdbId}`, k = `api_key=${encodeURIComponent(tmdbKey)}`;
        const [v, rec, pv] = await Promise.allSettled([getJSON(`${base}/videos?${k}&include_video_language=uk,en,null`), getJSON(`${base}/recommendations?${k}&language=uk-UA`), getJSON(`${base}/watch/providers?${k}`)]);
        const vids = (v.value && v.value.results || []).filter(x => x.site === 'YouTube');
        const tr = vids.find(x => x.type === 'Trailer' && x.iso_639_1 === 'uk') || vids.find(x => x.type === 'Trailer') || vids[0];
        if (tr) res.trailer = tr.key;
        res.similar = (rec.value && rec.value.results || []).filter(x => !isRussian(x) && x.poster_path).slice(0, 12).map(x => ({ title: x.title || x.name, orig: x.original_title || x.original_name, year: (x.release_date || x.first_air_date || '').slice(0, 4), poster: 'https://image.tmdb.org/t/p/w185' + x.poster_path, type: r.tmdbKind === 'movie' ? 'movie' : ((x.genre_ids || []).includes(16) && x.original_language === 'ja' ? 'anime' : 'series') }));
        const ua = pv.value && pv.value.results && pv.value.results.UA;
        if (ua) { const seen = new Set(); res.provLink = ua.link || '';
          [['flatrate','підписка'],['free','безкоштовно'],['ads','з рекламою'],['rent','оренда'],['buy','купівля']].forEach(([key, how]) => (ua[key] || []).forEach(p => { if (seen.has(p.provider_id)) return; seen.add(p.provider_id); res.providers.push({ name: p.provider_name, logo: 'https://image.tmdb.org/t/p/w92' + p.logo_path, how }); })); }
      }
    }
    if (it.type === 'anime' && !it.tvmOnly && (!res.trailer || !res.similar.length)) {
      const m = await anilistMedia(it, 'trailer{id site} recommendations(sort:RATING_DESC,perPage:12){nodes{mediaRecommendation{title{english romaji} startDate{year} coverImage{medium} countryOfOrigin}}}');
      if (m) {
        if (!res.trailer && m.trailer && m.trailer.site === 'youtube') res.trailer = m.trailer.id;
        if (!res.similar.length) res.similar = ((m.recommendations || {}).nodes || []).map(n => n.mediaRecommendation).filter(x => x && x.countryOfOrigin !== 'RU' && x.coverImage).map(x => ({ title: x.title.english || x.title.romaji, orig: x.title.romaji, year: String((x.startDate || {}).year || ''), poster: x.coverImage.medium, type: 'anime' }));
      }
    }
    if (!res.trailer && it.type === 'movie') {
      let title = it.wt || (meta[it.id] || {}).wikiTitle;
      if (title) { const ent = await wikidataFilm(title); const yt = (((ent && ent.claims || {}).P1651 || [])[0] || {}).mainsnak; if (yt && yt.datavalue) res.trailer = yt.datavalue.value; }
    }
  } catch(e) {}
  moreCache[it.id] = res; store.set('lists.more', moreCache);
  return res;
}
function moreHTML(it, x){
  if (!x) return '';
  let h = '';
  if (x.trailer) h += `<div class="trailer" data-trailer="${esc(x.trailer)}"><img alt="" loading="lazy" src="https://i.ytimg.com/vi/${esc(x.trailer)}/hqdefault.jpg" data-rm><button data-play aria-label="Дивитися трейлер"><svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg></button><span>Трейлер</span></div>`;
  if (x.providers.length) h += `<div class="box"><h3>Де дивитися в Україні</h3><div class="prov">${x.providers.map(p => `<span class="pv"><img alt="" src="${esc(p.logo)}" loading="lazy"><span><b>${esc(p.name)}</b><small>${esc(p.how)}</small></span></span>`).join('')}</div><p class="hint" style="margin-top:8px">Дані JustWatch через TMDB${safeUrl(x.provLink) ? ` · <a href="${esc(safeUrl(x.provLink))}" target="_blank" rel="noopener noreferrer">усі варіанти</a>` : ''}</p></div>`;
  else if (!tmdbKey && it.type !== 'anime') h += `<p class="hint" style="padding:0 4px;margin:0">Щоб бачити, де дивитися, і схожі фільми — додай ключ TMDB у налаштуваннях на Головній (⚙).</p>`;
  if (x.similar.length) h += `<div><div class="lbl" style="padding:0 4px 8px">Схоже</div><div class="simrow">${x.similar.map((s, i) => { const has = items.some(t => (t.orig && s.orig && t.orig.toLowerCase() === s.orig.toLowerCase()) || t.title.toLowerCase() === s.title.toLowerCase()); return `<div class="sim"><span class="poster" style="background:${tint(s.title)}">${esc(initials(s.title))}<img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(s.poster)}" data-ok data-rm></span><button class="add" data-sim="${i}" ${has ? 'disabled aria-label="Уже в списку"' : `aria-label="Додати «${esc(s.title)}» у «Планую»"`}>${has ? '✓' : '+'}</button><span class="st">${esc(s.title)}</span><span class="sy">${esc(s.year)}</span></div>`; }).join('')}</div></div>`;
  return h;
}


/* ---------- фон картки: розмитий постер на весь екран ---------- */
function setPosterBg(src, fallback){
  let bg = document.getElementById('ovBgImg');
  if (!bg) { bg = document.createElement('div'); bg.id = 'ovBgImg'; bg.className = 'ov-bg'; bg.setAttribute('aria-hidden', 'true'); $('#ov').insertBefore(bg, $('#sheet')); }
  bg.style.setProperty('--fb', fallback || '#555');
  if (bg.dataset.src === (src || '')) return;
  bg.dataset.src = src || '';
  bg.innerHTML = '';
  if (!src) return;
  /* плавне розмиття: маленька копія (¼ екрана) розмивається й збільшується — без квадратиків і майже без навантаження */
  bg.innerHTML = `<div class="ov-small"><img alt="" referrerpolicy="no-referrer" src="${esc(src)}" data-ok data-rm></div>`;
}
const clearPosterBg = () => { const bg = document.getElementById('ovBgImg'); if (bg) bg.remove(); };

/* ---------- колір картки з постера ---------- */
const accentCache = {};
function posterAccent(src, cb){
  if (!src) return; if (accentCache[src]) return cb(accentCache[src]);
  const im = new Image(); im.crossOrigin = 'anonymous'; im.referrerPolicy = 'no-referrer';
  im.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { const mx = Math.max(d[i], d[i+1], d[i+2]), mn = Math.min(d[i], d[i+1], d[i+2]); const w = 1 + (mx - mn) / 40; r += d[i] * w; g += d[i+1] * w; b += d[i+2] * w; n += w; }
    const col = [r / n, g / n, b / n].map(v => Math.round(v)); accentCache[src] = col; cb(col); } catch(e) {} };
  im.src = src;
}


/* ---------- колекції: франшизи й режисери ---------- */
const colsCache = store.get('lists.cols', {});
const normT = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function collections(){
  const movies = items.filter(i => i.type === 'movie'), byKey = {};
  movies.forEach(it => { const m = meta[it.id] || {};
    if (m.col && m.col.k) (byKey[m.col.k] = byKey[m.col.k] || { k: m.col.k, n: m.col.n, kind: 'col', items: [] }).items.push(it);
    (m.dir || []).forEach(d => (byKey[d.k] = byKey[d.k] || { k: d.k, n: d.n, kind: 'dir', items: [] }).items.push(it)); });
  return Object.values(byKey).filter(c => c.kind === 'col' ? c.items.length >= 1 : c.items.length >= 2)
    .map(c => { const cc = colsCache[c.k]; const total = cc && cc.parts ? Math.max(cc.parts.length, c.items.length) : c.items.length;
      return Object.assign(c, { total, watched: c.items.filter(i => i.status === 'watched').length }); })
    .filter(c => c.kind === 'dir' || c.total >= 2 || !colsCache[c.k])
    .sort((a, b) => (a.kind === 'col' ? 0 : 1) - (b.kind === 'col' ? 0 : 1) || b.items.length - a.items.length);
}
function renderCols(){
  const box = $('#cols'); if (!box) return;
  const show = ui.type === 'movie' && !ui.q && !ui.genre && !ui.short;
  const cs = show ? collections() : [];
  if (!cs.length) { box.innerHTML = ''; box.hidden = true; return; }
  box.hidden = false;
  const html = `<div class="cols-h">Колекції</div><div class="cols-row">${cs.map(c => `<button class="colc" data-col="${esc(c.k)}">
      <span class="stack">${c.items.slice(0, 3).map((it, n) => `<span class="sp s${n}">${posterHTML(it)}</span>`).join('')}</span>
      <b>${esc(c.kind === 'dir' ? 'Режисер: ' + c.n : c.n)}</b>
      <small>${c.watched} з ${c.total} переглянуто${c.total > c.items.length ? ` · ${c.total - c.items.length} немає в списку` : ''}</small>
      <span class="bar"><i style="width:${Math.round(c.watched / Math.max(1, c.total) * 100)}%"></i></span></button>`).join('')}</div>`;
  if (box.innerHTML !== html) box.innerHTML = html;
  box.querySelectorAll('.poster img').forEach(i => { if (i.complete && i.naturalWidth) i.classList.add('ok'); });
}
const SPARQL = q => getJSON('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q));
async function loadColParts(c){
  const cc = colsCache[c.k]; if (cc && cc.t > Date.now() - 1000*60*60*24*14) return cc.parts;
  let parts = [];
  try {
    if (c.k.startsWith('tc:') && tmdbKey) {
      const d = await getJSON(`https://api.themoviedb.org/3/collection/${c.k.slice(3)}?api_key=${encodeURIComponent(tmdbKey)}&language=uk-UA`);
      parts = (d.parts || []).filter(x => !isRussian(x)).map(x => ({ title: x.title, orig: x.original_title, year: (x.release_date || '').slice(0, 4), poster: x.poster_path ? 'https://image.tmdb.org/t/p/w185' + x.poster_path : '' }));
    } else if (c.k.startsWith('tp:') && tmdbKey) {
      const d = await getJSON(`https://api.themoviedb.org/3/person/${c.k.slice(3)}/movie_credits?api_key=${encodeURIComponent(tmdbKey)}&language=uk-UA`);
      parts = (d.crew || []).filter(x => x.job === 'Director' && !isRussian(x) && x.release_date).map(x => ({ title: x.title, orig: x.original_title, year: x.release_date.slice(0, 4), poster: x.poster_path ? 'https://image.tmdb.org/t/p/w185' + x.poster_path : '' }));
    } else if (c.k.startsWith('wd:')) {
      const q = c.k.slice(3), rel = c.kind === 'dir' ? 'P57' : 'P179';
      const r = await SPARQL(`SELECT ?film ?uk ?en (MIN(YEAR(?d)) AS ?y) ?art WHERE {
        ?film wdt:${rel} wd:${q} . ?film wdt:P31/wdt:P279? wd:Q11424 .
        FILTER NOT EXISTS { ?film wdt:P495 wd:Q159 }
        OPTIONAL { ?film rdfs:label ?uk FILTER(LANG(?uk) = "uk") } OPTIONAL { ?film rdfs:label ?en FILTER(LANG(?en) = "en") }
        OPTIONAL { ?film wdt:P577 ?d } OPTIONAL { ?art schema:about ?film ; schema:isPartOf <https://en.wikipedia.org/> }
      } GROUP BY ?film ?uk ?en ?art ORDER BY ?y LIMIT 40`);
      const seen = new Set();
      parts = (r.results.bindings || []).filter(b => { const k = b.film.value; if (seen.has(k)) return false; seen.add(k); return true; }).map(b => ({
        title: (b.uk || b.en || {}).value || '', orig: (b.en || {}).value || '', year: b.y ? String(b.y.value) : '',
        wt: b.art ? decodeURIComponent(b.art.value.split('/wiki/')[1] || '').replace(/_/g, ' ') : '' })).filter(p => p.title);
      const titles = parts.filter(p => p.wt).map(p => p.wt);
      for (let i = 0; i < titles.length; i += 20) {
        const d = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=200&titles=${encodeURIComponent(titles.slice(i, i + 20).join('|'))}`);
        const map = {}; ((d.query || {}).redirects || []).forEach(x => map[x.to] = x.from); ((d.query || {}).normalized || []).forEach(x => map[x.to] = map[x.to] || x.from);
        Object.values((d.query || {}).pages || {}).forEach(pg => { if (!pg.thumbnail) return; const t = pg.title; parts.forEach(p => { if (p.wt === t || p.wt === map[t]) p.poster = pg.thumbnail.source; }); });
      }
    }
  } catch(e) {}
  parts.sort((a, b) => (Number(a.year) || 9999) - (Number(b.year) || 9999));
  colsCache[c.k] = { parts, t: Date.now() }; store.set('lists.cols', colsCache);
  return parts;
}
const matchItem = p => items.find(i => i.type === 'movie' && ((p.wt && i.wt === p.wt) || ((normT(i.title) === normT(p.title) || (i.orig && normT(i.orig) === normT(p.orig))) && (!p.year || !i.year || Math.abs(Number(yearOf(i.year)) - Number(p.year)) <= 1))));
let colOpen = null;
async function openCol(k){
  const c = collections().find(x => x.k === k) || (() => { const m = Object.values(meta).find(m => (m.col && m.col.k === k) || (m.dir || []).some(d => d.k === k)) || {}; const n = (m.col && m.col.k === k) ? m.col.n : ((m.dir || []).find(d => d.k === k) || {}).n; return { k, n, kind: k.startsWith('tc:') || (m.col && m.col.k === k) ? 'col' : 'dir', items: [] }; })();
  colOpen = c; undoSnap = null;
  const paint = parts => {
    const rows = (parts && parts.length ? parts : c.items.map(it => ({ title: it.title, orig: it.orig, year: yearOf(it.year) }))).map(p => ({ p, it: matchItem(p) }));
    c.items.forEach(it => { if (!rows.some(r => r.it === it)) rows.push({ p: { title: it.title, orig: it.orig, year: yearOf(it.year) }, it }); });
    const watched = rows.filter(r => r.it && r.it.status === 'watched').length;
    $('#sheet').classList.remove('full'); clearPosterBg();
    $('#sheet').innerHTML = `<div class="grab"></div>
      <div class="row"><span class="lbl">${c.kind === 'dir' ? 'Режисер' : 'Франшиза'}</span><button class="done" data-close>Готово</button></div>
      <h2 class="col-t">${esc(c.n || 'Колекція')}</h2>
      <div class="col-p"><span class="bar"><i style="width:${Math.round(watched / Math.max(1, rows.length) * 100)}%"></i></span><span>${watched} з ${rows.length} переглянуто</span></div>
      ${parts ? '' : '<p class="hint">Шукаю всі фільми…</p>'}
      <div class="col-list">${rows.map((r, n) => { const st = r.it ? r.it.status : ''; const src = r.it ? (meta[r.it.id] || {}).poster : r.p.poster;
        return `<div class="col-r">${r.it ? `<button class="col-o" data-open="${esc(r.it.id)}">` : '<span class="col-o">'}<span class="poster" style="background:${tint(r.p.title)}">${esc(initials(r.p.title))}${src ? `<img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(src)}" data-ok data-rm>` : ''}</span>
          <span class="col-i"><b>${esc(r.it ? r.it.title : r.p.title)}</b><small>${esc(r.p.year || yearOf(r.it && r.it.year))}</small></span>${r.it ? '</button>' : '</span>'}
          ${st === 'watched' ? `<span class="st ok">✓ Переглянуто${r.it.pep ? ' ' + (r.it.pep === 5 ? '🔥' : '🌶️'.repeat(r.it.pep)) : ''}</span>` : st === 'watching' ? '<span class="st w">Дивлюся</span>' : st === 'planned' ? '<span class="st p">У планах</span>' : st === 'trash' ? '<span class="st p">' + TRASH + ' Розчарування</span>'
            : `<button class="st add2" data-coladd="${n}">＋ У плани</button>`}</div>`; }).join('')}</div>
      <p class="hint">${tmdbKey ? 'Дані: TMDB.' : 'Дані: Вікідані й Вікіпедія. Російські фільми відфільтровано.'}</p>`;
    $('#sheet').querySelectorAll('img').forEach(i => { if (i.complete && i.naturalWidth) i.classList.add('ok'); });
    $('#sheet').onclickRows = rows;
  };
  paint(colsCache[k] && colsCache[k].parts);
  $('#ov').dataset.id = ''; $('#ov').hidden = false;
  if (!colsCache[k] || colsCache[k].t < Date.now() - 1000*60*60*24*14) { const parts = await loadColParts(c); if (colOpen === c && !$('#ov').hidden && !$('#ov').dataset.id) paint(parts); }
}
function colAdd(n){
  const rows = $('#sheet').onclickRows || [], r = rows[n]; if (!r || r.it) return;
  const it = { id: 'u' + Date.now().toString(36), type: 'movie', status: 'planned', title: r.p.title, orig: r.p.orig || r.p.title, year: r.p.year, imdb: '', overview: '' };
  if (r.p.wt) it.wt = r.p.wt;
  items.unshift(it); if (r.p.poster) { meta[it.id] = { poster: r.p.poster, t: 0 }; saveMeta(); }
  save(); render(); toast(`«${it.title}» додано в «Планую»`); window.TyuSound && TyuSound.play('pop'); openCol(colOpen.k);
}
const colBlock = it => { const m = meta[it.id] || {}; const list = [];
  if (m.col && m.col.k) list.push({ k: m.col.k, l: 'Франшиза: ' + m.col.n }); (m.dir || []).forEach(d => list.push({ k: d.k, l: 'Режисер: ' + d.n }));
  return list.length ? list.map(x => `<button data-colk="${esc(x.k)}">${esc(x.l)} ›</button>`).join('') : ''; };
function paintColBlock(id){ const it = items.find(i => i.id === id); if (it && $('#ov').dataset.id === id && $('#scol')) $('#scol').innerHTML = colBlock(it); renderCols(); }


/* ---------- сітка сезонів ---------- */
const epCache = store.get('lists.epcache', {});
async function loadEpisodes(it){
  const c = epCache[it.id]; if (c && c.t > Date.now() - 1000*60*60*12) return c;
  let res = null;
  try {
    let sh = null;
    if (it.type === 'series' || it.tvmOnly || it.tvm) sh = await tvmazeShow(it);
    else if (it.type === 'anime') { try { sh = await tvmazeShow(it); } catch(e) {} }
    if (sh) {
      const eps = await getJSON(`https://api.tvmaze.com/shows/${sh.id}/episodes`);
      res = { eps: eps.filter(e => e.number != null).map(e => ({ s: e.season, n: e.number, name: e.name || '', at: e.airstamp || e.airdate || '' })), ended: sh.status === 'Ended', src: 'TVmaze', t: Date.now() };
    } else if (it.type === 'anime') {
      const m = await anilistMedia(it, 'episodes status nextAiringEpisode{episode}');
      const total = m && (m.episodes || (m.nextAiringEpisode && m.nextAiringEpisode.episode - 1));
      if (total) res = { eps: Array.from({ length: m.episodes || total }, (_, i) => ({ s: 1, n: i + 1, name: '', at: (m.nextAiringEpisode && i + 1 >= m.nextAiringEpisode.episode) ? '2999-01-01' : '' })), ended: m.status === 'FINISHED', src: 'AniList', t: Date.now() };
    }
  } catch(e) {}
  if (res) { epCache[it.id] = res; store.set('lists.epcache', epCache); }
  return res;
}
const epKey = e => e.s + '.' + e.n;
const aired = e => !e.at || new Date(e.at) <= new Date();
let selSeason = {};
function seasonsHTML(it, data){
  if (!data || !data.eps.length) return '';
  const seen = new Set(it.seen || []);
  const seasons = [...new Set(data.eps.map(e => e.s))].sort((a, b) => a - b);
  const airedEps = data.eps.filter(aired), next = airedEps.find(e => !seen.has(epKey(e))) || data.eps.find(e => !aired(e));
  let cur = selSeason[it.id]; if (!seasons.includes(cur)) cur = next ? next.s : seasons[seasons.length - 1];
  const inS = data.eps.filter(e => e.s === cur), sAired = inS.filter(aired), sSeen = sAired.filter(e => seen.has(epKey(e))).length;
  const fmt = d => new Date(d).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' });
  return `<div class="ss-top"><h3>Сезони</h3><span>${airedEps.filter(e => seen.has(epKey(e))).length} з ${airedEps.length} переглянуто</span></div>
    ${next ? `<div class="ss-next">${aired(next) ? 'Наступна' : 'Вийде ' + fmt(next.at)}: <b>сезон ${next.s}, серія ${next.n}</b>${next.name ? ' «' + esc(next.name) + '»' : ''}</div>` : '<div class="ss-next">Усе переглянуто ✓</div>'}
    ${seasons.length > 1 ? `<div class="ss-tabs">${seasons.map(n => { const a = data.eps.filter(e => e.s === n && aired(e)); const done = a.length && a.every(e => seen.has(epKey(e))); return `<button data-ss="${n}" aria-pressed="${n === cur}" class="${done ? 'done' : ''}">Сезон ${n}${done ? ' ✓' : ''}</button>`; }).join('')}</div>` : ''}
    <div class="ss-head"><span>Сезон ${cur} · ${sSeen} з ${sAired.length}</span>${sAired.length ? `<button data-ssall="${cur}">${sSeen === sAired.length ? 'Зняти всі' : 'Весь сезон ✓'}</button>` : ''}</div>
    <div class="ss-grid">${inS.map(e => { const a = aired(e), on = seen.has(epKey(e)); return `<button class="epi${on ? ' on' : ''}${a ? '' : ' fut'}" data-epk="${epKey(e)}" ${a ? '' : 'disabled'} title="${esc((e.name ? e.name + ' · ' : '') + (e.at ? (a ? '' : 'вийде ') + fmt(e.at) : ''))}" aria-label="Серія ${e.n}${on ? ', переглянуто' : ''}">${e.n}</button>`; }).join('')}</div>
    <p class="hint" style="margin:0">Торкнись серії, щоб відмітити. Утримуй — відмітити всі до неї. Дані: ${data.src}.</p>`;
}
function applySeen(it, data, opts){
  const airedEps = data.eps.filter(aired), seen = new Set(it.seen || []);
  const cnt = airedEps.filter(e => seen.has(epKey(e))).length;
  it.ep = cnt; it.total = data.ended ? data.eps.length : airedEps.length;
  let next = it.status;
  if (it.status === 'trash') { save(); render(); return false; }   /* відмітки серій не витягують із розчарувань */
  if (cnt === 0) next = it.status === 'watched' ? 'planned' : it.status;
  else if (cnt === airedEps.length && data.ended) next = 'watched';
  else next = 'watching';
  if (next !== it.status) { setStatus(it.id, next, cnt); return true; }
  save(); render(); return false;
}
function paintSeasons(id){
  const it = items.find(i => i.id === id), box = $('#seasons'); if (!it || !box || $('#ov').dataset.id !== id) return;
  const data = epCache[id]; if (!data) return;
  box.innerHTML = seasonsHTML(it, data); box.hidden = !box.innerHTML;
  const step = $('#epStep'); if (step) step.remove();
}
function migrateSeen(it, data){
  if (it.seen || !it.ep) return;
  it.seen = data.eps.filter(aired).slice(0, it.ep).map(epKey); save();
}
let epLp = null;
document.addEventListener('pointerdown', e => {
  const b = e.target.closest('.ss-grid .epi'); if (!b || b.disabled) return;
  epLp = { b, t: setTimeout(() => { epLp.fired = true; markUpTo(b.dataset.epk); if (navigator.vibrate) try { navigator.vibrate(10); } catch(_){} }, 480) };
});
['pointerup', 'pointercancel', 'pointermove'].forEach(ev => document.addEventListener(ev, e => { if (!epLp) return; if (ev === 'pointermove' && Math.hypot(e.movementX, e.movementY) < 3) return; clearTimeout(epLp.t); if (ev !== 'pointermove') setTimeout(() => { epLp = null; }, 50); }));
function markUpTo(k){
  const id = $('#ov').dataset.id, it = items.find(i => i.id === id), data = epCache[id]; if (!it || !data) return;
  const [s, n] = k.split('.').map(Number);
  const keys = data.eps.filter(e => aired(e) && (e.s < s || (e.s === s && e.n <= n))).map(epKey);
  it.seen = [...new Set((it.seen || []).concat(keys))];
  undoSnap = null;
  if (!applySeen(it, data)) paintSeasons(id);
  toast(`Відмічено до серії ${n} (сезон ${s})`);
}
function toggleEp(k){
  window.TyuSound && TyuSound.play('tick');
  const id = $('#ov').dataset.id, it = items.find(i => i.id === id), data = epCache[id]; if (!it || !data) return;
  const seen = new Set(it.seen || []); if (seen.has(k)) seen.delete(k); else seen.add(k); it.seen = [...seen];
  if (!applySeen(it, data)) paintSeasons(id);
}
function toggleSeason(sn){
  const id = $('#ov').dataset.id, it = items.find(i => i.id === id), data = epCache[id]; if (!it || !data) return;
  const keys = data.eps.filter(e => e.s === sn && aired(e)).map(epKey), seen = new Set(it.seen || []);
  const all = keys.every(k => seen.has(k)); keys.forEach(k => all ? seen.delete(k) : seen.add(k)); it.seen = [...seen];
  if (!applySeen(it, data)) paintSeasons(id);
}

let lbList = [], lbIdx = 0;
function openLb(list, i){ lbList = list; lbIdx = i; showLb(); $('#lb').hidden = false; }
function showLb(){ $('#lbImg').src = lbList[lbIdx].full; $('#lbCnt').textContent = `${lbIdx + 1} / ${lbList.length}`; $('#lbPv').hidden = $('#lbNx').hidden = lbList.length < 2; }
$('#lbX').onclick = () => { $('#lb').hidden = true; };
$('#lbPv').onclick = () => { lbIdx = (lbIdx - 1 + lbList.length) % lbList.length; showLb(); };
$('#lbNx').onclick = () => { lbIdx = (lbIdx + 1) % lbList.length; showLb(); };
$('#lb').addEventListener('click', e => { if (e.target.id === 'lb') $('#lb').hidden = true; });

/* ---------- картка ---------- */
function openSheet(id){
  const it = items.find(i => i.id === id); if (!it) return;
  const m = meta[id] || {}; const r = ratingOf(it);
  const overview = it.overview || m.ukOverview || m.overview || 'Опис завантажується…';
  const total = it.total || m.episodes;
  const metaLine = [yearOf(it.year), total ? total + ' ' + plural(total, 'серія', 'серії', 'серій') : '', m.rt ? (it.type === 'movie' ? Math.floor(m.rt / 60) + ' год ' + (m.rt % 60) + ' хв' : '~' + m.rt + ' хв серія') : ''].filter(Boolean).join(' · ');
  const back = it.prev && it.prev !== 'watched' ? it.prev : 'planned';
  const keepScroll = !$('#ov').hidden && $('#ov').dataset.id === id ? $('#sheet').scrollTop : 0;
  $('#sheet').setAttribute('aria-label', it.title);
  const psrc = (meta[id] || {}).poster || '';
  $('#sheet').style.removeProperty('--acc');
  $('#sheet').classList.add('full');
  setPosterBg(psrc, tint(id));
  $('#sheet').innerHTML = `
    <div class="grab"></div>
    <div class="row"><span class="lbl">${TYPE[it.type]} · ${LABEL[it.status]}</span><button class="done" data-close>Готово</button></div>
    <div class="hero">${posterHTML(it, true)}
      <div style="flex:1;display:flex;flex-direction:column;gap:6px">
        <h2>${esc(it.title)}</h2>
        ${it.orig && it.orig !== it.title ? `<span class="sub">${esc(it.orig)}</span>` : ''}
        <span class="meta">${esc(metaLine)}</span>
        <div class="gchips" id="sgen">${genreChips(it)}</div>
        <div class="chips"><span class="chip">${STAR}${r.s ? esc(r.s) + ' ' : ''}${esc(r.v)}</span>${m.rating && r.s === 'IMDb' ? `<span class="chip">${esc(m.rsrc)} ${esc(m.rating)}</span>` : ''}</div>
      </div>
    </div>
    <div class="box"><h3>Короткий зміст</h3><p>${esc(overview)}</p></div>
    ${it.type === 'movie' ? `<div class="colchips" id="scol">${colBlock(it)}</div>` : ''}
    ${it.status === 'watched' ? `<div class="box" style="display:flex;flex-direction:column;gap:10px"><h3 style="margin:0">Мій рейтинг${it.pep === 5 ? ' · вогонь!' : it.pep ? ' · ' + it.pep + ' з 5' : ''}</h3>
      <div class="pep" role="group" aria-label="Мій рейтинг у перчиках">${[1,2,3,4,5].map(n => `<button data-pep="${n}" class="${(it.pep||0) >= n ? 'on' : ''}" aria-pressed="${it.pep===n}" aria-label="${n === 5 ? 'Вогонь — максимум' : n + ' з 5 перчиків'}">${n === 5 ? '🔥' : '🌶️'}</button>`).join('')}</div>
      ${it.watchedAt ? `<span class="meta">Переглянуто ${new Date(it.watchedAt).toLocaleDateString('uk-UA', {day:'numeric', month:'long', year:'numeric'})}</span>` : ''}</div>` : ''}
    ${it.type !== 'movie' ? `<div class="box seasons" id="seasons" ${epCache[id] ? '' : 'hidden'}>${epCache[id] ? seasonsHTML(it, epCache[id]) : ''}</div>` : ''}
    ${it.status === 'watching' && total && !(epCache[id] && epCache[id].eps.length) ? `<div class="row box" id="epStep" style="padding:8px 8px 8px 16px"><span>Серія ${it.ep||0} з ${total}</span><div class="stepper"><button data-ep="-1" aria-label="Мінус серія">−</button><button data-ep="1" aria-label="Плюс серія">+</button></div></div>` : ''}
    <div><div class="lbl" style="padding:0 4px 8px">Статус</div>
      <div class="seg" role="group" aria-label="Статус" style="max-width:none">${['watching','planned','watched'].map(k => `<button aria-pressed="${it.status===k}" data-set="${k}">${LABEL[k]}</button>`).join('')}</div></div>
    ${it.status === 'trash' ? `<div class="box trashbox"><h3 style="margin:0">${TRASH} Розчарування</h3><p>Не зайшло. Лежить окремо від інших списків і не потрапляє в підбірки.${it.trashedAt ? ' Позначено ' + new Date(it.trashedAt).toLocaleDateString('uk-UA', {day:'numeric', month:'long', year:'numeric'}) : ''}</p></div>
      <button class="big back" data-untrash>Повернути в «${LABEL[it.prevT && it.prevT !== 'trash' ? it.prevT : 'planned']}»</button>`
    : it.status === 'watched' ? `<button class="big back" data-unwatch>Повернути в «${LABEL[back]}»</button>` : `<button class="big go" data-watch>✓ Позначити переглянутим</button>`}
    ${it.status !== 'trash' ? `<button class="big del" data-trash>${TRASH} Розчарування — не зайшло</button>` : ''}
    <div id="extras">${extrasHTML(extrasCache[id] && (extrasCache[id].shots.length || extrasCache[id].cast.length) ? extrasCache[id] : null)}</div>
    <div id="more" class="more">${moreHTML(it, moreCache[id])}</div>
    <div class="box" style="display:flex;flex-direction:column;gap:10px"><h3 style="margin:0">Нотатка</h3>
      <textarea class="mynote" id="myNote" placeholder="Враження, з ким дивився, що порадили…">${esc(it.note || '')}</textarea></div>
    <button class="big del" data-refresh>Оновити дані з інтернету</button>
    <button class="big del" data-remove style="color:var(--tint)">Видалити зі списку</button>`;
  $('#sheet').querySelectorAll('img').forEach(i => { if (i.complete && i.naturalWidth) i.classList.add('ok'); });
  if (keepScroll) $('#sheet').scrollTop = keepScroll;
  $('#ov').dataset.id = id; $('#ov').hidden = false;
  if (!meta[id]) want(it);
  if (!(meta[id] && meta[id].fx === FX)) loadFacts(it).then(() => { paintGenres(id); paintColBlock(id); }).catch(() => {});
  if (it.type !== 'movie') loadEpisodes(it).then(d => { if (!d) return; migrateSeen(it, d); paintSeasons(id); }).catch(() => {});
  loadExtras(it).then(x => { if ($('#ov').dataset.id === id && $('#extras')) $('#extras').innerHTML = extrasHTML(x); });
  if (!moreCache[id] || moreCache[id].t < Date.now() - 1000*60*60*24*7) loadMore(it).then(x => { if ($('#ov').dataset.id === id && $('#more') && !$('#more iframe')) $('#more').innerHTML = moreHTML(it, x); });
}
$('#sheet').addEventListener('change', e => { if (e.target.id === 'myNote') { const it = items.find(i => i.id === $('#ov').dataset.id); if (it) { it.note = e.target.value.trim(); save(); } } });
const closeSheet = () => { $('#ov').hidden = true; $('#ov').dataset.id = ''; $('#sheet').querySelectorAll('iframe').forEach(f => f.remove()); };
$('#ovBg').onclick = closeSheet;
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#lb').hidden) $('#lb').hidden = true; else if (!$('#ov').hidden) closeSheet(); } else if (!$('#lb').hidden && e.key === 'ArrowRight') $('#lbNx').click(); else if (!$('#lb').hidden && e.key === 'ArrowLeft') $('#lbPv').click(); });
$('#sheet').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const id = $('#ov').dataset.id, it = items.find(i => i.id === id);
  if (b.dataset.close !== undefined) closeSheet();
  else if (b.dataset.set) { if (it && it.status !== b.dataset.set) setStatus(id, b.dataset.set); }
  else if (b.dataset.pep && it) { const n = Number(b.dataset.pep); it.pep = it.pep === n ? 0 : n; save(); window.TyuSound && TyuSound.play(it.pep === 5 ? 'tyu' : 'tick');
    b.parentNode.querySelectorAll('button').forEach(x => { const k = Number(x.dataset.pep); x.classList.toggle('on', (it.pep || 0) >= k); x.setAttribute('aria-pressed', it.pep === k); });
    const h = b.closest('.box').querySelector('h3'); if (h) h.textContent = 'Мій рейтинг' + (it.pep === 5 ? ' · вогонь!' : it.pep ? ' · ' + it.pep + ' з 5' : '');
    document.querySelectorAll(`[data-r="${CSS.escape(id)}"]`).forEach(el => { el.innerHTML = STAR + esc(ratingOf(it).v) + (it.pep ? `<span class="mine" title="Мій рейтинг"><span class="peps">${'🌶️'.repeat(Math.min(it.pep, 4)) + (it.pep === 5 ? '🔥' : '')}</span></span>` : ''); }); }
  else if (b.dataset.watch !== undefined) setStatus(id, 'watched');
  else if (b.dataset.trash !== undefined) setStatus(id, 'trash');
  else if (b.dataset.untrash !== undefined) untrash(id);
  else if (b.dataset.unwatch !== undefined) unwatch(id);
  else if (b.dataset.ep && it) { delete it.seen; const total = it.total || (meta[id]||{}).episodes; const n = Math.max(0, (it.ep||0) + Number(b.dataset.ep)); if (total && n >= total) { it.total = total; setStatus(id, 'watched', total); } else setStatus(id, 'watching', n); }
  else if (b.dataset.refresh !== undefined && it) { b.textContent = 'Оновлюю…'; await loadMeta(it, true); render(); openSheet(id); }
  else if (b.dataset.remove !== undefined && it) { undoSnap = JSON.stringify(items); items = items.filter(i => i.id !== id); removed.push(id); store.set('lists.removed', removed); save(); closeSheet(); render(); toast(`«${it.title}» видалено`); }
  else if (b.dataset.epk) { if (epLp && epLp.fired) return; toggleEp(b.dataset.epk); }
  else if (b.dataset.ss) { selSeason[id] = Number(b.dataset.ss); paintSeasons(id); }
  else if (b.dataset.ssall) toggleSeason(Number(b.dataset.ssall));
  else if (b.dataset.colk) openCol(b.dataset.colk);
  else if (b.dataset.open && !$('#ov').dataset.id) openSheet(b.dataset.open);
  else if (b.dataset.coladd !== undefined) colAdd(Number(b.dataset.coladd));
  else if (b.dataset.gf && it) { undoSnap = null; closeSheet(); ui.type = it.type; ui.genre = b.dataset.gf; ui.short = false; save(); render(); scrollTo({ top: 0, behavior: 'smooth' }); const act = $('#genres button[aria-pressed="true"]'); if (act) act.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); toast(`Жанр: ${b.dataset.gf}`); }
  else if (b.dataset.play !== undefined) { const t = b.closest('.trailer'); t.classList.add('playing'); const vid = encodeURIComponent(t.dataset.trailer); t.innerHTML = `<iframe src="https://www.youtube.com/embed/${vid}?autoplay=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}" title="Трейлер" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" allowfullscreen></iframe>`; t.insertAdjacentHTML('afterend', `<a class="yt-out" href="https://www.youtube.com/watch?v=${vid}" target="_blank" rel="noopener">Не відтворюється? Відкрити в YouTube ↗</a>`); }
  else if (b.dataset.sim !== undefined && it) { const x = (moreCache[id] || {}).similar || [], sm = x[Number(b.dataset.sim)]; if (!sm) return;
    const nid = 'u' + Date.now().toString(36); items.unshift({ id: nid, type: sm.type, status: 'planned', title: sm.title, orig: sm.orig, year: sm.year, imdb: '', overview: '' });
    if (sm.poster) { meta[nid] = { poster: sm.poster, t: 0 }; saveMeta(); }
    undoSnap = null; save(); render(); b.disabled = true; b.textContent = '✓'; toast(`«${sm.title}» додано в «Планую»`); window.TyuSound && TyuSound.play('pop'); }
  else if (b.dataset.shot !== undefined) { const x = extrasCache[id]; if (x) openLb(x.shots, Number(b.dataset.shot)); }
  else if (b.dataset.add) addFound(b.dataset.add);
  else if (b.dataset.savekey !== undefined) { tmdbKey = $('#keyIn').value.trim(); store.set('lists.tmdb', tmdbKey); meta = {}; saveMeta(); closeSheet(); render(); toast(tmdbKey ? 'Ключ TMDB збережено' : 'Ключ видалено'); }
});

/* ---------- події списку ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.closest('#sheet')) return;
  if (b.dataset.type) { ui.type = b.dataset.type; save(); render(); }
  else if (b.dataset.status) { ui.status = b.dataset.status; save(); render(); }
  else if (b.dataset.open) openSheet(b.dataset.open);
  else if (b.dataset.col) openCol(b.dataset.col);
  else if (b.dataset.check) { const it = items.find(i => i.id === b.dataset.check); if (it.status === 'watched') unwatch(it.id); else setStatus(it.id, 'watched'); }
});

/* ---------- додавання ---------- */
let found = [];
$('#btnAdd').onclick = () => {
  $('#sheet').setAttribute('aria-label', 'Додати');
  $('#sheet').classList.remove('full'); clearPosterBg(); $('#sheet').innerHTML = `
    <div class="grab"></div>
    <div class="row"><span style="font-size:17px;font-weight:600">Додати: ${esc({movie:'фільм',series:'серіал',anime:'аніме'}[ui.type])}</span><button class="done" data-close>Готово</button></div>
    <div class="field"><label for="addQ" class="sr">Назва</label><input id="addQ" type="search" placeholder="Назва (краще оригінальна)" autocomplete="off" enterkeyhint="search"></div>
    <div class="results" id="res"></div>
    <p class="hint">Нове потрапить у «Планую». Тип можна змінити вгорі списку перед додаванням.</p>`;
  $('#ov').dataset.id = ''; $('#ov').hidden = false;
  let t; $('#addQ').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => search(e.target.value.trim()), 400); });
  $('#addQ').addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(t); search(e.target.value.trim()); } });
  setTimeout(() => $('#addQ').focus(), 50);
};
async function search(q){
  const box = $('#res'); if (!box) return;
  if (q.length < 2) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="res lbl">Шукаю…</div>';
  try {
    if (tmdbKey) {
      const kind = ui.type === 'movie' ? 'movie' : 'tv';
      const d = await getJSON(`https://api.themoviedb.org/3/search/${kind}?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(q)}&language=uk-UA`);
      found = (d.results||[]).filter(r => !isRussian(r)).slice(0,8).map(r => ({ title: r.title || r.name, orig: r.original_title || r.original_name, year: yearOf(r.release_date || r.first_air_date), poster: r.poster_path ? 'https://image.tmdb.org/t/p/w154' + r.poster_path : '' }));
    } else if (ui.type === 'series') {
      const d = await getJSON('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(q));
      found = d.filter(x => !isRussian({ language: x.show.language, country: (x.show.network||x.show.webChannel||{}).country && (x.show.network||x.show.webChannel).country.code })).slice(0,8).map(x => ({ tvm: x.show.id, title: x.show.name, orig: x.show.name, year: yearOf(x.show.premiered), poster: x.show.image ? x.show.image.medium.replace('http:','https:') : '' }));
    } else if (ui.type === 'anime') {
      const query = 'query($s:String){Page(perPage:8){media(search:$s,type:ANIME){id countryOfOrigin title{romaji english} startDate{year} coverImage{medium}}}}';
      const d = await getJSON('https://graphql.anilist.co', { method:'POST', headers:{'Content-Type':'application/json','Accept':'application/json'}, body: JSON.stringify({ query, variables:{ s:q } }) });
      found = d.data.Page.media.filter(m => m.countryOfOrigin !== 'RU').map(m => ({ ani: m.id, title: m.title.english || m.title.romaji, orig: m.title.romaji, year: String(m.startDate.year||''), poster: m.coverImage.medium }));
    } else {
      const d = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=8&gsrsearch=${encodeURIComponent(q + ' film')}&prop=pageimages|description&piprop=thumbnail&pithumbsize=160&pilicense=any`);
      found = Object.values((d.query||{}).pages||{}).filter(p => !isRussian({ description: p.description })).sort((a,b)=>a.index-b.index).map(p => ({ wt: p.title, title: p.title.replace(/ \(.*film\)$/,''), orig: p.title.replace(/ \(.*film\)$/,''), year: ((p.title.match(/\((\d{4})/)||[])[1]) || ((p.description||'').match(/\d{4}/)||[''])[0], poster: p.thumbnail ? p.thumbnail.source : '' }));
    }
    box.innerHTML = found.length ? found.map((f,i) => `<button class="res" data-add="${i}">${f.poster ? `<img alt="" referrerpolicy="no-referrer" src="${esc(f.poster)}">` : '<span class="ph"></span>'}<span style="display:flex;flex-direction:column"><span style="font-weight:600">${esc(f.title)}</span><span class="lbl">${esc([f.year, f.orig !== f.title ? f.orig : ''].filter(Boolean).join(' · '))}</span></span></button>`).join('') : '<div class="res lbl">Нічого не знайдено</div>';
  } catch(e) { box.innerHTML = '<div class="res lbl">Не вдалося з\'єднатися з джерелом даних</div>'; }
}
function addFound(i){
  const f = found[Number(i)]; if (!f) return;
  const it = { id: 'u' + Date.now().toString(36), type: ui.type, status: 'planned', title: f.title, orig: f.orig, year: f.year, imdb: '', overview: '' };
  if (f.tvm) it.tvm = f.tvm; if (f.ani) it.ani = f.ani; if (f.wt) it.wt = f.wt;
  const dup = items.find(x => x.type === it.type && ((it.tvm && x.tvm === it.tvm) || (it.ani && x.ani === it.ani) || (normT(x.title) === normT(it.title) && yearOf(x.year) === yearOf(it.year))));
  if (dup) { toast(dup.status === 'trash' ? `«${f.title}» лежить у розчаруваннях ${TRASH}` : `«${f.title}» уже є в списку`); return; }
  if (f.poster) meta[it.id] = { poster: f.poster, t: 0 };
  undoSnap = null;
  items.unshift(it); ui.status = 'planned'; save(); closeSheet(); render(); toast(`«${f.title}» додано в «Планую»`); window.TyuSound && TyuSound.play('pop');
}

render();
/* відкриття картки з головної: kino.html#open=<id> */
const hashOpen = () => { const hm = location.hash.match(/^#open=(.+)$/); if (!hm) return; const id = decodeURIComponent(hm[1]); history.replaceState(null, '', location.pathname); if (items.some(i => i.id === id)) openSheet(id); };
hashOpen(); addEventListener('hashchange', hashOpen);
}
