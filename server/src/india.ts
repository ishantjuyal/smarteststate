import { states as subdivisions } from './states.js'
import type { Level } from './problems.js'

// Each prompt has a permanent topic and key. Only the three distractors vary.
export type Fact = {
  id: string
  topic: string
  level: Level
  stem: string
  correct: string
  alternatives: string[]
  explanation: string
  source: string
}
export const facts: Fact[] = []
const states = Object.keys(subdivisions).filter(
  (k) => !['AN', 'CH', 'DN', 'DL', 'JK', 'LA', 'LD', 'PY'].includes(k),
)
const state = (key: string) => subdivisions[key][0]

const airports: Record<string, string> = {
  BLR: 'Bengaluru',
  BOM: 'Mumbai',
  DEL: 'Delhi',
  HYD: 'Hyderabad',
  MAA: 'Chennai',
  CCU: 'Kolkata',
  BHO: 'Bhopal',
  PAT: 'Patna',
  JAI: 'Jaipur',
  LKO: 'Lucknow',
  GAU: 'Guwahati',
  COK: 'Kochi',
  IDR: 'Indore',
  AMD: 'Ahmedabad',
  NAG: 'Nagpur',
  PNQ: 'Pune',
  RPR: 'Raipur',
  BBI: 'Bhubaneswar',
  IXC: 'Chandigarh',
  DED: 'Dehradun',
  JDH: 'Jodhpur',
  IMF: 'Imphal',
  JSA: 'Jaisalmer',
  CNN: 'Kannur',
  DIB: 'Dibrugarh',
  DMU: 'Dimapur',
  TRV: 'Thiruvananthapuram',
  TIR: 'Tirupati',
  VNS: 'Varanasi',
  UDR: 'Udaipur',
  STV: 'Surat',
  SXR: 'Srinagar',
  CJB: 'Coimbatore',
  ATQ: 'Amritsar',
  IXR: 'Ranchi',
  IXA: 'Agartala',
}
for (const [code, city] of Object.entries(airports)) {
  add(
    'airport',
    code,
    [
      'BLR',
      'DEL',
      'HYD',
      'PAT',
      'JAI',
      'BHO',
      'LKO',
      'NAG',
      'JDH',
      'TIR',
      'SXR',
      'COK',
      'AMD',
      'IDR',
    ].includes(code)
      ? 'E'
      : 'M',
    `Your boarding pass says ${code}. Which city are you flying to?`,
    city,
    Object.values(airports),
    `${code} is an airport code for ${city}.`,
    'https://www.airindia.com/in/en/travel-information/airport-information.html',
  )
}

const rivers: Record<string, string> = {
  Varanasi: 'Ganga',
  Agra: 'Yamuna',
  Ahmedabad: 'Sabarmati',
  Surat: 'Tapi',
  Kota: 'Chambal',
  Hyderabad: 'Musi',
  Kolkata: 'Hooghly',
  Guwahati: 'Brahmaputra',
  Vijayawada: 'Krishna',
  Nashik: 'Godavari',
  Tiruchirappalli: 'Kaveri',
  Jabalpur: 'Narmada',
  Ujjain: 'Shipra',
  Srinagar: 'Jhelum',
  Lucknow: 'Gomti',
  Mathura: 'Yamuna',
  Haridwar: 'Ganga',
}
for (const [city, river] of Object.entries(rivers)) {
  add(
    'river',
    city,
    ['Agra', 'Varanasi', 'Guwahati', 'Haridwar', 'Kolkata'].includes(city) ? 'E' : 'M',
    `Which of these rivers flows through ${city}?`,
    river,
    [...new Set(Object.values(rivers))],
    `${city} sits on the banks of the ${river}.`,
    'https://www.bookofexams.in/notes/indian-cities-on-river-banks-list/',
  )
}

const stadiums: Record<string, string> = {
  'Eden Gardens': 'Kolkata Knight Riders',
  'Wankhede Stadium': 'Mumbai Indians',
  'M. Chinnaswamy Stadium': 'Royal Challengers Bengaluru',
  'Arun Jaitley Stadium': 'Delhi Capitals',
  'M. A. Chidambaram Stadium': 'Chennai Super Kings',
  'Sawai Mansingh Stadium': 'Rajasthan Royals',
  'Ekana Cricket Stadium': 'Lucknow Super Giants',
  'Narendra Modi Stadium': 'Gujarat Titans',
  'Rajiv Gandhi International Cricket Stadium in Hyderabad': 'Sunrisers Hyderabad',
}
for (const [venue, team] of Object.entries(stadiums)) {
  add(
    'stadium',
    venue,
    'E',
    `Which IPL team calls ${venue} home?`,
    team,
    Object.values(stadiums),
    `${venue} is a home ground of the ${team}.`,
    'https://www.iplt20.com/venues',
  )
}
const borders: Record<string, string[]> = {
  Bangladesh: ['WB', 'AS', 'ML', 'TR', 'MZ'],
  Nepal: ['UK', 'UP', 'BR', 'WB', 'SK'],
  Bhutan: ['AS', 'WB', 'AR', 'SK'],
  Myanmar: ['AR', 'NL', 'MN', 'MZ'],
}
for (const [country, codes] of Object.entries(borders)) {
  const source =
    country === 'Bangladesh'
      ? 'https://www.mha.gov.in/MHA1/Par2017/pdfs/par2025-pdfs/LS11022025/1175.pdf'
      : 'https://mha.gov.in/files/annual_reports_documents/AREnglish_24032026.pdf#page=38'
  add(
    'border',
    country,
    'E',
    `Which of these states shares a land border with ${country}?`,
    state(codes[0]),
    states.filter((s) => !codes.includes(s)).map(state),
    `${codes.map(state).join(', ')} share a border with ${country}.`,
    source,
  )
  add(
    'border',
    country + '-count',
    'M',
    `How many Indian states share a land border with ${country}?`,
    String(codes.length),
    ['2', '3', '4', '5', '6', '7'],
    `${codes.map(state).join(', ')} share a border with ${country}.`,
    source,
  )
}

function add(
  topic: string,
  key: string,
  level: Level,
  stem: string,
  correct: string,
  choices: string[],
  explanation: string,
  source: string,
) {
  facts.push({
    id: topic + '.' + key,
    topic,
    level,
    stem,
    correct,
    alternatives: choices.filter((c) => c !== correct),
    explanation,
    source,
  })
}
function places(
  topic: string,
  level: Level,
  ask: (place: string) => string,
  source: string,
  groups: Record<string, string>,
) {
  for (const [code, list] of Object.entries(groups)) {
    const choices = (states.includes(code) ? states : [...states, 'DL', 'JK', 'CH', 'PY']).map(state)
    // A second, familiar way into regional topics. Keep the original ID for repeat protection.
    const clue = level === 'M' && capitals[code] ? ` Its capital is ${capitals[code]}.` : ''
    for (const place of list.split('|')) {
      add(
        topic,
        place,
        clue ? 'E' : level,
        ask(place) + clue,
        state(code),
        choices,
        `${place} — ${state(code)}.`,
        source,
      )
    }
  }
}

const capitals: Record<string, string> = {
  AR: 'Itanagar',
  CG: 'Raipur',
  GA: 'Panaji',
  GJ: 'Gandhinagar',
  HR: 'Chandigarh',
  JH: 'Ranchi',
  KL: 'Thiruvananthapuram',
  MP: 'Bhopal',
  MH: 'Mumbai',
  MN: 'Imphal',
  ML: 'Shillong',
  NL: 'Kohima',
  TN: 'Chennai',
  TS: 'Hyderabad',
  UP: 'Lucknow',
  WB: 'Kolkata',
}
for (const [code, city] of Object.entries(capitals)) {
  add(
    'capital',
    code,
    'E',
    `What is the capital of ${state(code)}?`,
    city,
    Object.values(capitals),
    `${city} is the capital of ${state(code)}.`,
    'https://en.wikipedia.org/wiki/List_of_state_and_union_territory_capitals_in_India',
  )
}

places(
  'city',
  'E',
  (name) => `In which state is the city of ${name}?`,
  'https://aimapp2.aim.gov.in/aic/files/List%20of%20selected%20Smart%20Cities.pdf',
  {
    AP: 'Visakhapatnam|Tirupati|Kakinada',
    AR: 'Pasighat',
    AS: 'Guwahati',
    BR: 'Muzaffarpur|Bhagalpur',
    GJ: 'Ahmedabad|Surat|Vadodara|Rajkot|Dahod',
    HR: 'Karnal|Faridabad',
    HP: 'Dharamshala|Shimla',
    KA: 'Mangaluru|Belagavi|Shivamogga|Tumakuru|Davanagere',
    KL: 'Kochi',
    MP: 'Indore|Jabalpur|Gwalior|Satna|Ujjain',
    MH: 'Navi Mumbai|Nashik|Thane|Solapur|Nagpur|Pune|Pimpri-Chinchwad',
    OD: 'Rourkela',
    PB: 'Ludhiana|Jalandhar|Amritsar',
    RJ: 'Ajmer',
    SK: 'Namchi',
    TN: 'Tiruchirappalli|Tirunelveli|Dindigul|Thanjavur|Tiruppur|Salem|Vellore|Coimbatore|Madurai|Erode|Thoothukudi',
    TS: 'Warangal|Karimnagar',
    UP: 'Moradabad|Aligarh|Saharanpur|Bareilly|Jhansi|Kanpur|Varanasi|Ghaziabad|Agra',
    UK: 'Dehradun',
    WB: 'Haldia',
  },
)
places('metro', 'E', (name) => `Which state is home to ${name}?`, 'https://www.niti.gov.in/node/2278', {
  MH: 'Kalyan-Dombivli|Vasai-Virar',
  UP: 'Meerut|Prayagraj',
  JH: 'Dhanbad',
  WB: 'Howrah',
  AP: 'Vijayawada',
  RJ: 'Jodhpur',
})

places(
  'dance',
  'M',
  (name) => `Which state is traditionally associated with the ${name} dance?`,
  'https://crpf.mha.gov.in/Upload/MediaGallery/CRPF_Samachar_May-_June__2025.pdf#page=39',
  {
    HP: 'Nati',
    PB: 'Bhangra',
    UK: 'Choliya',
    RJ: 'Kalbelia',
    GJ: 'Garba|Dandiya Raas',
    MH: 'Lavani',
    TS: 'Perini Thandavam',
    BR: 'Jat-Jatin',
    TR: 'Hojagiri',
    ML: 'Laho',
    AR: 'Bardo Chham',
    AS: 'Bihu|Sattriya',
    NL: 'Chang Lo',
    MZ: 'Cheraw',
    OD: 'Ghumura',
  },
)

places(
  'reserve',
  'M',
  (name) => `In which state is the ${name} Tiger Reserve?`,
  'https://ntca.gov.in/tiger-reserves/',
  {
    KA: 'Bandipur|Bhadra|Kali|Nagarahole|Biligiri Ranganatha Temple',
    UK: 'Corbett|Rajaji',
    MP: 'Kanha|Bandhavgarh|Panna|Satpura|Ratapani|Madhav|Veerangana Durgavati',
    AS: 'Manas|Nameri|Kaziranga|Orang',
    MH: 'Melghat|Tadoba-Andhari|Sahyadri|Nawegaon-Nagzira|Bor',
    JH: 'Palamau',
    RJ: 'Ranthambore|Sariska|Mukundra Hills|Ramgarh Vishdhari|Dholpur-Karauli',
    OD: 'Similipal|Satkosia',
    WB: 'Sundarban|Buxa',
    KL: 'Periyar|Parambikulam',
    CG: 'Indravati|Udanti-Sitanadi|Achanakmar|Guru Ghasidas-Tamor Pingla',
    AR: 'Namdapha|Pakke|Kamlang',
    UP: 'Dudhwa|Pilibhit|Ranipur',
    TN: 'Kalakad-Mundanthurai|Anamalai|Mudumalai|Sathyamangalam|Srivilliputhur Megamalai',
    BR: 'Valmiki',
    MZ: 'Dampa',
    TS: 'Kawal|Amrabad',
  },
)

const gi = 'https://ipindia.gov.in/frontend/pdf/gi/registered/State_wise_Registered_GI_of_India.pdf'
places('food', 'M', (name) => `Which state is known for GI-tagged ${name}?`, gi, {
  AP: 'Guntur Sannam chilli|Tirupati laddu|Bandar laddu|Atreyapuram Pootharekulu',
  AS: 'Tezpur litchi|Boka Chaul|Kaji Nemu|Judima',
  BR: 'Bhagalpuri Zardalu|Katarni rice|Mithila Makhana|Silao Khaja',
  CG: 'Jeeraphool rice',
  GA: 'Harmal chilli|Feni',
  GJ: 'Bhalia wheat|Amalsad Chikoo',
  HP: 'Kangra tea',
  KA: 'Coorg oranges|Nanjanagud bananas|Byadagi chilli|Appemidi mangoes|Kamalapur red bananas|Bangalore blue grapes|Dharwad Pedha|Chikmagalur Arabica coffee',
  KL: 'Navara rice|Palakkadan Matta rice|Pokkali rice|Vazhakulam pineapple|Wayanad Jeerakasala rice|Kaipad rice|Tirur betel leaf',
  NL: 'Naga tree tomato',
  OD: 'Kandhamal Haladi|Koraput Kalajeera rice|Kendrapara Rasabali|Dhenkanal Magji',
  TN: 'Virupakshi hill bananas|Erode turmeric|Kodaikanal Malai Poondu|Panruti jackfruit|Srivilliputtur Palkova|Palani Panchamirtham|Ooty Varkey|Salem sago',
  TS: 'Warangal Chapata chilli',
  UP: 'Allahabad Surkha guava|Kalanamak rice|Banaras Langda mango|Muzaffarnagar jaggery',
  UK: 'Munsyari Rajma',
  WB: 'Darjeeling tea|Malda Fazli mango|Tulaipanji rice|Gobindabhog rice|Baruipur guava',
})
places('craft', 'H', (name) => `Which state is associated with the GI tag for ${name}?`, gi, {
  AP: 'Srikalahasti Kalamkari|Venkatagiri sarees|Bobbili Veena|Durgi stone carvings|Udayagiri wooden cutlery|Narasapur crochet lace',
  AS: 'Muga silk|Sarthebari metal craft|Majuli manuscript painting',
  BR: 'Manjusha art',
  CG: 'Bastar iron craft|Bastar wooden craft',
  GJ: 'Tangaliya shawls|Patan Patola|Sankheda furniture|Kutch embroidery|Kutch Rogan craft|Ahmedabad Sodagari block print|Bharuch Sujani weaving',
  HP: 'Kullu shawls|Kinnauri shawls|Chamba Chappal',
  KA: 'Mysore silk|Bidriware|Channapatna toys|Kasuti embroidery|Ilkal sarees|Kinhal toys|Udupi sarees',
  KL: 'Nilambur teak',
  NL: 'Chakhesang shawls',
  OD: 'Kotpad handloom fabric|Sambalpuri Bandha sarees|Habaspuri sarees',
  RJ: 'Kota Doria|Molela clay work|Sanganeri hand block printing|Pokaran pottery|Jaipur blue pottery|Nathdwara Pichhwai painting|Bikaner Kashidakari',
  TN: 'Kancheepuram silk|Madurai Sungudi|Thanjavur dolls|Nagercoil temple jewellery|Chettinad Kottan|Kandangi sarees|Mahabalipuram stone sculpture|Swamimalai bronze icons|Vilachery clay toys',
  TS: 'Pochampally Ikat|Nirmal toys|Cheriyal paintings|Narayanpet handloom sarees|Warangal Durries|Telia Rumal',
  UP: 'Lucknow Chikan craft|Firozabad glass|Moradabad metal craft|Khurja pottery|Agra Durrie|Banaras Gulabi Meenakari|Varanasi wooden lacquerware|Mirzapur Pital Bartan|Meerut scissors|Sambhal horn craft',
})

function years(
  topic: string,
  source: string,
  ask: (name: string) => string,
  description: string,
  entries: Record<number, string>,
) {
  const choices = Object.keys(entries)
  for (const [year, list] of Object.entries(entries)) {
    for (const name of list.split('|')) {
      add(topic, name, 'H', ask(name), year, choices, `${name} ${description} ${year}.`, source)
    }
  }
}
years(
  'launch',
  'https://www.isro.gov.in/ISRO_EN/SpacecraftMissions.html',
  (name) => `In what year was ${name} launched?`,
  'launched in',
  {
    1979: 'Bhaskara-1',
    1981: 'APPLE|Bhaskara-2',
    1982: 'INSAT-1A',
    1983: 'INSAT-1B',
    1988: 'INSAT-1C',
    1990: 'INSAT-1D',
    1999: 'Oceansat-1',
    2002: 'Kalpana-1',
    2003: 'Resourcesat-1',
    2004: 'EDUSAT',
    2005: 'Cartosat-1',
    2007: 'Cartosat-2',
    2008: 'Chandrayaan-1',
    2009: 'Oceansat-2',
    2011: 'Resourcesat-2',
    2013: 'India’s Mars Orbiter Mission|IRNSS-1A',
    2015: 'AstroSat',
    2018: 'HySIS',
    2019: 'Cartosat-3|Chandrayaan-2',
    2020: 'EOS-01',
    2023: 'Aditya-L1|Chandrayaan-3',
    2024: 'XPoSat|SpaDeX',
    2025: 'NISAR',
  },
)

const heritage = 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2043018'
places('heritage', 'M', (name) => `Which state or UT would you visit to see ${name}?`, heritage, {
  UP: 'Agra Fort|the Taj Mahal|Fatehpur Sikri',
  MH: 'the Ajanta Caves|the Ellora Caves|the Elephanta Caves|Chhatrapati Shivaji Terminus',
  TN: 'the monuments of Mahabalipuram|the Great Living Chola Temples',
  OD: 'the Sun Temple at Konark',
  RJ: 'Keoladeo National Park',
  KA: 'Hampi|the monuments at Pattadakal|the Sacred Ensembles of the Hoysalas',
  MP: 'the Khajuraho temples|the Buddhist monuments at Sanchi|the Bhimbetka rock shelters',
  UK: 'the Valley of Flowers National Park',
  DL: 'Humayun’s Tomb|Qutb Minar|the Red Fort complex',
  BR: 'the Mahabodhi Temple at Bodh Gaya|the ruins of Nalanda Mahavihara',
  GJ: 'Champaner-Pavagadh Archaeological Park|Rani-ki-Vav|Dholavira',
  HP: 'Great Himalayan National Park',
  SK: 'Khangchendzonga National Park',
  TS: 'Ramappa Temple',
  WB: 'Santiniketan',
  AS: 'the Ahom Moidams',
})
years(
  'unesco',
  'https://whc.unesco.org/en/statesparties/in',
  (name) => `When did UNESCO add ${name} to the World Heritage List?`,
  'joined the list in',
  {
    1983: 'Agra Fort|the Taj Mahal|the Ajanta Caves|the Ellora Caves',
    1984: 'the Konark Sun Temple|the monuments at Mahabalipuram',
    1985: 'Kaziranga National Park|Keoladeo National Park|Manas Wildlife Sanctuary',
    1986: 'Fatehpur Sikri|the monuments at Hampi|the monuments at Khajuraho',
    1987: 'the Elephanta Caves|Sundarbans National Park|the monuments at Pattadakal',
    1989: 'the Buddhist monuments at Sanchi',
    1993: 'Humayun’s Tomb|Qutb Minar and its monuments',
    2002: 'the Mahabodhi Temple complex',
    2003: 'the Bhimbetka rock shelters',
    2004: 'Chhatrapati Shivaji Terminus|Champaner-Pavagadh',
    2007: 'the Red Fort complex',
    2010: 'Jaipur’s Jantar Mantar',
    2012: 'the Western Ghats',
    2014: 'Rani-ki-Vav|Great Himalayan National Park',
    2016: 'Khangchendzonga National Park|the Nalanda Mahavihara site',
    2017: 'the historic city of Ahmedabad',
    2018: 'Mumbai’s Victorian Gothic and Art Deco ensembles',
    2019: 'Jaipur City',
    2021: 'Dholavira|Ramappa Temple',
    2023: 'Santiniketan|the Sacred Ensembles of the Hoysalas',
    2024: 'the Ahom Moidams',
  },
)

const presidents = [
  'Rajendra Prasad',
  'Sarvepalli Radhakrishnan',
  'Zakir Husain',
  'V. V. Giri',
  'Fakhruddin Ali Ahmed',
  'Neelam Sanjiva Reddy',
  'Zail Singh',
  'R. Venkataraman',
  'Shankar Dayal Sharma',
  'K. R. Narayanan',
  'A. P. J. Abdul Kalam',
  'Pratibha Patil',
  'Pranab Mukherjee',
  'Ram Nath Kovind',
]
presidents.forEach((name, i) => {
  const ordinal = ['first', 'second', 'third'][i] ?? i + 1 + 'th'
  add(
    'president',
    String(i + 1),
    i < 3 ? 'E' : 'M',
    `Who was India’s ${ordinal} president?`,
    name,
    presidents,
    `${name} was president number ${i + 1}.`,
    'https://www.presidentofindia.gov.in/former-presidents',
  )
})

const sport =
  'https://indianexpress.com/article/sports/sport-others/olympics-full-list-of-indias-medallists-9487351/'
const medals: [string, string, string][] = [
  ['K. D. Jadhav', 'Wrestling', 'Helsinki 1952'],
  ['Leander Paes', 'Tennis', 'Atlanta 1996'],
  ['Karnam Malleswari', 'Weightlifting', 'Sydney 2000'],
  ['Rajyavardhan Rathore', 'Shooting', 'Athens 2004'],
  ['Abhinav Bindra', 'Shooting', 'Beijing 2008'],
  ['Vijender Singh', 'Boxing', 'Beijing 2008'],
  ['Sushil Kumar', 'Wrestling', 'Beijing 2008'],
  ['Vijay Kumar', 'Shooting', 'London 2012'],
  ['Saina Nehwal', 'Badminton', 'London 2012'],
  ['Mary Kom', 'Boxing', 'London 2012'],
  ['Yogeshwar Dutt', 'Wrestling', 'London 2012'],
  ['Gagan Narang', 'Shooting', 'London 2012'],
  ['P. V. Sindhu', 'Badminton', 'Rio 2016'],
  ['Sakshi Malik', 'Wrestling', 'Rio 2016'],
  ['Mirabai Chanu', 'Weightlifting', 'Tokyo 2020'],
  ['Lovlina Borgohain', 'Boxing', 'Tokyo 2020'],
  ['Ravi Kumar Dahiya', 'Wrestling', 'Tokyo 2020'],
  ['Bajrang Punia', 'Wrestling', 'Tokyo 2020'],
  ['Neeraj Chopra', 'Javelin throw', 'Tokyo 2020'],
  ['Manu Bhaker', 'Shooting', 'Paris 2024'],
  ['Sarabjot Singh', 'Shooting', 'Paris 2024'],
  ['Swapnil Kusale', 'Shooting', 'Paris 2024'],
]
const events = [...new Set(medals.map((m) => m[1]))]
const editions = [...new Set(medals.map((m) => m[2]))]
for (const [name, event, edition] of medals) {
  const explanation = `${name} first won an Olympic medal at ${edition} (${event}).`
  add(
    'event',
    name,
    'E',
    `In which sport or event did ${name} win an Olympic medal?`,
    event,
    events,
    explanation,
    sport,
  )
  add(
    'edition',
    name,
    'M',
    `At which Olympics did ${name} first win a medal for India?`,
    edition,
    editions,
    explanation,
    sport,
  )
}
