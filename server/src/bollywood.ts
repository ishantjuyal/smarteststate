import type { Fact } from './india.js'
import type { Level } from './problems.js'

export const dailyLevels = ['E', 'E', 'E', 'M', 'M', 'M', 'M', 'H', 'H', 'X'] as const
export type DailyFact = Omit<Fact, 'level'> & { level: (typeof dailyLevels)[number] }

// One question per film. Keep the key stable for both players' recent histories.
// The studio or film page is attached to the card for question reviews.
export const bollywood: Fact[] = []
function film(
  page: string,
  level: Level,
  topic: string,
  stem: string,
  correct: string,
  alternatives: [string, string, string],
  explanation: string,
  // Supply a film slug for sources whose URLs end in an opaque article or catalogue ID.
  key = page
    .split('/')
    .filter(Boolean)
    .at(-1)!
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, ''),
) {
  bollywood.push({
    id: 'bollywood.' + key,
    level,
    topic,
    stem,
    correct,
    alternatives,
    explanation,
    source: page,
  })
}

const yrf = 'https://www.yashrajfilms.com/movies/'
film(
  yrf + 'dilwale-dulhania-le-jayenge',
  'E',
  'cast',
  'Who plays Simran opposite Shah Rukh Khan in DDLJ?',
  'Kajol',
  ['Rani Mukerji', 'Juhi Chawla', 'Madhuri Dixit'],
  'Kajol plays Simran, who meets Raj on a train trip through Europe.',
)
film(
  yrf + 'chak-de-india',
  'E',
  'sport',
  'In Chak De! India, which sport does Kabir Khan coach?',
  'Hockey',
  ['Cricket', 'Football', 'Kabaddi'],
  'The former captain returns to coach India’s women’s hockey team.',
)
film(
  yrf + 'dhoom',
  'E',
  'plot',
  'How do the robbers make their getaways in the first Dhoom?',
  'Motorbikes',
  ['Speedboats', 'Helicopters', 'Sports cars'],
  'Their bikes are so fast that the police recruit a mechanic to help catch them.',
)
film(
  yrf + 'sultan',
  'E',
  'sport',
  'In Sultan, what sport brings Sultan Ali Khan and Aarfa together?',
  'Wrestling',
  ['Badminton', 'Archery', 'Boxing'],
  'Both wrestlers come from the same town and dream of competing for India.',
)
film(
  yrf + 'band-baaja-baaraat',
  'E',
  'plot',
  'What business do Shruti and Bittoo start in Band Baaja Baaraat?',
  'Wedding planning',
  ['Food delivery', 'Fashion design', 'Real estate'],
  'The pair plan weddings together in Delhi.',
)
film(
  yrf + 'mohabbatein',
  'M',
  'location',
  'What is the name of the school run by Narayan Shankar in Mohabbatein?',
  'Gurukul',
  ['St. Teresa’s', 'St. Xavier’s', 'Rajput College'],
  'Amitabh Bachchan plays Gurukul’s strict headmaster.',
)
film(
  yrf + 'rab-ne-bana-di-jodi',
  'H',
  'character',
  'Where does Surinder Sahni work in Rab Ne Bana Di Jodi?',
  'Punjab Power',
  ['Punjab Police', 'Indian Railways', 'India Post'],
  'Surinder works for Punjab Power when he meets Taani.',
)
film(
  yrf + 'pathaan',
  'E',
  'cast',
  'Who plays Jim, the head of Outfit X in Pathaan?',
  'John Abraham',
  ['Saif Ali Khan', 'Arjun Rampal', 'Hrithik Roshan'],
  'John Abraham plays the mercenary who goes up against Pathaan.',
)
film(
  yrf + 'veer-zaara',
  'M',
  'character',
  'What is Veer’s job when he first meets Zaara in Veer-Zaara?',
  'Rescue pilot',
  ['Lawyer', 'Surgeon', 'Journalist'],
  'Veer is an Indian Air Force pilot who rescues Zaara after a bus accident.',
)
film(
  yrf + 'war',
  'E',
  'cast',
  'In War (2019), which actor plays the agent Kabir?',
  'Hrithik Roshan',
  ['Tiger Shroff', 'Shahid Kapoor', 'Sidharth Malhotra'],
  'Hrithik plays Kabir, while Tiger Shroff plays Khalid.',
)
film(
  yrf + 'ek-tha-tiger',
  'H',
  'location',
  'In Ek Tha Tiger, which city does Tiger visit to keep tabs on a scientist?',
  'Dublin',
  ['Prague', 'Vienna', 'Lisbon'],
  'The mission takes Tiger to Dublin, where he meets Zoya.',
)
film(
  yrf + 'rocket-singh-salesman-of-the-year',
  'M',
  'cast',
  'Who plays Harpreet, the rookie salesman in Rocket Singh?',
  'Ranbir Kapoor',
  ['Ranveer Singh', 'Imran Khan', 'Abhay Deol'],
  'Ranbir Kapoor plays a graduate who chooses a career in sales.',
)
film(
  yrf + 'dum-laga-ke-haisha',
  'M',
  'plot',
  'In Dum Laga Ke Haisha, what does Prem sell in his Haridwar shop?',
  'Audio cassettes',
  ['Wedding clothes', 'School books', 'Kitchen utensils'],
  'The film is set in the 1990s, as CDs are starting to replace cassettes.',
)
film(
  yrf + 'hichki',
  'E',
  'character',
  'What job does Naina Mathur dream of in Hichki?',
  'Teacher',
  ['Chef', 'Lawyer', 'Pilot'],
  'Rani Mukerji plays Naina, who finally gets her own class after many interviews.',
)
film(
  yrf + 'darr',
  'M',
  'cast',
  'Who plays Kiran in Yash Chopra’s Darr?',
  'Juhi Chawla',
  ['Sridevi', 'Kajol', 'Manisha Koirala'],
  'Juhi Chawla stars alongside Sunny Deol and Shah Rukh Khan.',
)
film(
  yrf + 'silsila',
  'M',
  'character',
  'In Silsila, what kind of writer is Amit?',
  'Poet',
  ['Crime reporter', 'Playwright', 'Biographer'],
  'Amitabh Bachchan plays the poet Amit opposite Rekha and Jaya Bachchan.',
)
film(
  yrf + 'mardaani',
  'M',
  'title',
  'Which film introduces Mumbai police inspector Shivani Shivaji Roy?',
  'Mardaani',
  ['Akira', 'Kahaani', 'Talaash'],
  'Mardaani follows Shivani as she searches for a missing teenager.',
)
film(
  yrf + 'fan',
  'E',
  'title',
  'In which film does Shah Rukh Khan play both superstar Aryan and admirer Gaurav?',
  'Fan',
  ['Ra.One', 'Duplicate', 'Don'],
  'Shah Rukh Khan plays both sides of a dangerous obsession in Fan.',
)
film(
  yrf + 'dil-to-pagal-hai',
  'M',
  'cast',
  'Who plays Nisha in Dil To Pagal Hai?',
  'Karisma Kapoor',
  ['Madhuri Dixit', 'Raveena Tandon', 'Urmila Matondkar'],
  'Karisma Kapoor is Nisha, while Madhuri Dixit plays Pooja.',
)
film(
  yrf + 'bunty-aur-babli',
  'H',
  'character',
  'What are the real first names of the original Bunty and Babli?',
  'Rakesh and Vimmi',
  ['Raj and Simran', 'Rahul and Tina', 'Akash and Shalini'],
  'Rakesh and Vimmi leave their small towns and become the double act Bunty and Babli.',
)

const excel = 'https://www.excelmovies.com/films/'
film(
  excel + 'dil-chahta-hai/',
  'M',
  'director',
  'Who directed Dil Chahta Hai?',
  'Farhan Akhtar',
  ['Zoya Akhtar', 'Karan Johar', 'Imtiaz Ali'],
  'Farhan Akhtar directed the story of friends Akash, Sameer and Siddharth.',
)
film(
  excel + 'gully-boy/',
  'E',
  'music',
  'Which kind of music does the hero of Gully Boy pursue?',
  'Rap',
  ['Ghazal', 'Jazz', 'Opera'],
  'Gully Boy follows a young rapper in Mumbai’s hip-hop scene.',
)
film(
  excel + 'rock-on/',
  'E',
  'title',
  'Which film follows four former bandmates who reunite after ten years?',
  'Rock On!!',
  ['Rockstar', 'Aashiqui 2', 'Secret Superstar'],
  'Farhan Akhtar and Arjun Rampal play two of the bandmates in Rock On!!',
)
film(
  excel + 'lakshya/',
  'E',
  'plot',
  'Which service does Karan join in Lakshya?',
  'Army',
  ['Navy', 'Air Force', 'Coast Guard'],
  'After an early setback, Karan decides to give the Army another try.',
)
film(
  excel + 'dil-dhadakne-do/',
  'E',
  'location',
  'Where does the family celebrate a 30th wedding anniversary in Dil Dhadakne Do?',
  'On a cruise ship',
  ['At a hill station', 'On a houseboat', 'In a palace'],
  'Friends and family join the couple on a cruise in Zoya Akhtar’s film.',
)
film(
  excel + 'raees/',
  'M',
  'location',
  'Which Indian state is the backdrop for the bootlegging story in Raees?',
  'Gujarat',
  ['Rajasthan', 'Maharashtra', 'Punjab'],
  'The story unfolds against the backdrop of prohibition in Gujarat.',
)
film(
  excel + 'fukrey/',
  'E',
  'cast',
  'Who plays Bholi Punjaban in Fukrey?',
  'Richa Chadha',
  ['Huma Qureshi', 'Swara Bhasker', 'Kalki Koechlin'],
  'Richa Chadha plays the formidable don the friends run into.',
)
film(
  excel + 'talaash/',
  'H',
  'director',
  'Who directed the Aamir Khan mystery Talaash (2012)?',
  'Reema Kagti',
  ['Zoya Akhtar', 'Sujoy Ghosh', 'Sriram Raghavan'],
  'Reema Kagti directed the mystery and worked on the story with Zoya Akhtar.',
)

const wiki = 'https://en.wikipedia.org/wiki/'
film(
  wiki + 'Sholay',
  'E',
  'character',
  'Which bandit are Jai and Veeru hired to capture in Sholay?',
  'Gabbar Singh',
  ['Mogambo', 'Kancha Cheena', 'Shakaal'],
  'Amjad Khan plays Gabbar Singh in the 1975 film.',
)
film(
  wiki + 'Mughal-e-Azam',
  'E',
  'character',
  'In Mughal-e-Azam, which prince falls in love with Anarkali?',
  'Salim',
  ['Dara Shikoh', 'Khurram', 'Murad'],
  'Salim’s father, Emperor Akbar, opposes the match.',
)
film(
  wiki + 'Mother_India',
  'M',
  'cast',
  'Who plays Radha in Mother India (1957)?',
  'Nargis',
  ['Madhubala', 'Nutan', 'Meena Kumari'],
  'Nargis plays a mother struggling to raise her sons in a village.',
)
film(
  wiki + 'Lagaan',
  'E',
  'sport',
  'What game must the villagers win to avoid paying tax in Lagaan?',
  'Cricket',
  ['Hockey', 'Polo', 'Football'],
  'The villagers take on the British officers at their own game, cricket.',
)
film(
  wiki + '3_Idiots',
  'E',
  'plot',
  'What do Rancho, Farhan and Raju study in 3 Idiots?',
  'Engineering',
  ['Medicine', 'Law', 'Architecture'],
  'The three friends meet at the Imperial College of Engineering.',
)
film(
  wiki + 'Dangal_(2016_film)',
  'E',
  'title',
  'Which film follows wrestlers Geeta and Babita as their father trains them?',
  'Dangal',
  ['Sultan', 'Panga', 'Gold'],
  'Aamir Khan plays Mahavir Singh Phogat in Dangal.',
)
film(
  wiki + 'Taare_Zameen_Par',
  'E',
  'character',
  'What subject does Mr Nikumbh teach in Taare Zameen Par?',
  'Art',
  ['English', 'Maths', 'Science'],
  'Aamir Khan plays the art teacher who helps Ishaan at boarding school.',
)
film(
  wiki + 'Rang_De_Basanti',
  'M',
  'music',
  'Who composed the music for Rang De Basanti?',
  'A. R. Rahman',
  ['Pritam', 'Amit Trivedi', 'Vishal–Shekhar'],
  'A. R. Rahman scored Rakeysh Omprakash Mehra’s 2006 film.',
)
film(
  wiki + 'PK_(film)',
  'E',
  'title',
  'In which film does Aamir Khan play an alien sent to study Earth?',
  'PK',
  ['Dhoom 3', 'Ghajini', 'Talaash'],
  'The traveller from another planet is the title character in PK.',
)
film(
  wiki + 'Mr._India_(1987_film)',
  'E',
  'plot',
  'What power does the gadget in Mr. India give Arun?',
  'Invisibility',
  ['Time travel', 'Super strength', 'Mind reading'],
  'Anil Kapoor’s character uses a device that can make him disappear.',
)
film(
  wiki + 'Queen_(2013_film)',
  'E',
  'title',
  'Which film follows Rani on a solo honeymoon in Paris and Amsterdam?',
  'Queen',
  ['Cocktail', 'English Vinglish', 'Dear Zindagi'],
  'In Queen, Rani goes on the trip even after her fiancé calls off the wedding.',
)
film(
  wiki + 'Koi..._Mil_Gaya',
  'E',
  'character',
  'What name is given to the alien in Koi... Mil Gaya?',
  'Jadoo',
  ['G.One', 'Rohit', 'Chitti'],
  'Rohit makes contact with Jadoo using his father’s computer.',
)
film(
  wiki + 'Krrish',
  'E',
  'cast',
  'Who wears the superhero mask in Krrish?',
  'Hrithik Roshan',
  ['Tiger Shroff', 'Akshay Kumar', 'Abhishek Bachchan'],
  'Hrithik Roshan plays two roles in this sequel to Koi... Mil Gaya.',
)
film(
  wiki + 'Kuch_Kuch_Hota_Hai',
  'M',
  'director',
  'Which film was Karan Johar’s first as a director?',
  'Kuch Kuch Hota Hai',
  ['Kal Ho Naa Ho', 'Kabhi Alvida Naa Kehna', 'My Name Is Khan'],
  'Karan Johar made his directing debut with Kuch Kuch Hota Hai in 1998.',
)
film(
  wiki + 'Kabhi_Khushi_Kabhie_Gham...',
  'E',
  'cast',
  'Who plays Poo in Kabhi Khushi Kabhie Gham?',
  'Kareena Kapoor',
  ['Kajol', 'Preity Zinta', 'Rani Mukerji'],
  'Kareena Kapoor plays the grown-up Pooja, Anjali’s younger sister.',
)
film(
  wiki + 'Jab_We_Met',
  'E',
  'plot',
  'Where do Geet and Aditya first meet in Jab We Met?',
  'On a train',
  ['At a wedding', 'At an airport', 'On a bus'],
  'Aditya boards a train and meets the talkative Geet Dhillon.',
)
film(
  wiki + 'Zindagi_Na_Milegi_Dobara',
  'E',
  'location',
  'Which country do the friends drive across in Zindagi Na Milegi Dobara?',
  'Spain',
  ['Italy', 'France', 'Greece'],
  'Kabir’s bachelor trip takes the friends across Spain for three weeks.',
)
film(
  wiki + 'Bajrangi_Bhaijaan',
  'E',
  'plot',
  'Which country is the lost girl trying to get home to in Bajrangi Bhaijaan?',
  'Pakistan',
  ['Nepal', 'Bangladesh', 'Bhutan'],
  'Shahida gets separated from her mother in India and needs to get back to Pakistan.',
)
film(
  wiki + 'Barfi!',
  'M',
  'location',
  'In Barfi!, which hill town is home to the title character?',
  'Darjeeling',
  ['Shimla', 'Mussoorie', 'Ooty'],
  'Ranbir Kapoor plays Barfi, a young man from Darjeeling.',
)
film(
  wiki + 'Jodhaa_Akbar',
  'E',
  'cast',
  'Who plays Jodhaa opposite Hrithik Roshan in Jodhaa Akbar?',
  'Aishwarya Rai',
  ['Madhuri Dixit', 'Deepika Padukone', 'Preity Zinta'],
  'Aishwarya Rai plays the princess of Amber in this 2008 film.',
)
film(
  wiki + 'Jawan_(film)',
  'M',
  'director',
  'Who made his Hindi directing debut with Jawan?',
  'Atlee',
  ['Lokesh Kanagaraj', 'S. Shankar', 'Mani Ratnam'],
  'Atlee directed Shah Rukh Khan in a double role as father and son.',
)
film(
  wiki + '12th_Fail',
  'E',
  'plot',
  'Which service does Manoj Kumar Sharma join in 12th Fail?',
  'IPS',
  ['IAS', 'IRS', 'IFS'],
  'Vikrant Massey plays Sharma on his journey to the Indian Police Service.',
)
film(
  wiki + 'Stree_(2018_film)',
  'M',
  'location',
  'Which town is haunted by the spirit in Stree (2018)?',
  'Chanderi',
  ['Kota', 'Mathura', 'Bareilly'],
  'The story takes place in Chanderi, where filming also began.',
)
film(
  wiki + 'Laapataa_Ladies',
  'E',
  'title',
  'In which film do two brides get accidentally swapped on a train?',
  'Laapataa Ladies',
  ['Queen', 'Tanu Weds Manu', 'Band Baaja Baaraat'],
  'The mix-up sets the two brides on different journeys in Kiran Rao’s film.',
)
film(
  wiki + 'Bhool_Bhulaiyaa',
  'H',
  'adaptation',
  'The 2007 film Bhool Bhulaiyaa remakes which Malayalam film?',
  'Manichitrathazhu',
  ['Drishyam', 'Ramji Rao Speaking', 'Kireedam'],
  'Priyadarshan remade Fazil’s 1993 film Manichitrathazhu in Hindi.',
)
film(
  wiki + 'Mary_Kom_(film)',
  'E',
  'sport',
  'In the film Mary Kom, what sport does Priyanka Chopra compete in?',
  'Boxing',
  ['Wrestling', 'Judo', 'Weightlifting'],
  'Priyanka plays the world champion boxer Mary Kom.',
)
film(
  wiki + 'Bhaag_Milkha_Bhaag',
  'E',
  'sport',
  'Who plays the sprinter Milkha Singh in Bhaag Milkha Bhaag?',
  'Farhan Akhtar',
  ['Shahid Kapoor', 'Vicky Kaushal', 'Ranveer Singh'],
  'Farhan Akhtar portrays the Olympian in the 2013 sports drama.',
)
film(
  wiki + 'Om_Shanti_Om',
  'E',
  'credits',
  'Which actress made her Hindi film debut in Om Shanti Om?',
  'Deepika Padukone',
  ['Anushka Sharma', 'Katrina Kaif', 'Sonam Kapoor'],
  'Deepika debuted in Hindi cinema opposite Shah Rukh Khan in 2007.',
)
film(
  wiki + 'Kal_Ho_Naa_Ho',
  'E',
  'location',
  'Which city is home to Naina in Kal Ho Naa Ho?',
  'New York',
  ['London', 'Paris', 'Sydney'],
  'Naina meets her new neighbour Aman in New York City.',
)
film(
  wiki + 'Dil_Se..',
  'M',
  'director',
  'Who directed Shah Rukh Khan and Manisha Koirala in Dil Se?',
  'Mani Ratnam',
  ['Yash Chopra', 'Subhash Ghai', 'Ram Gopal Varma'],
  'Mani Ratnam wrote and directed the 1998 romantic thriller.',
)

film(
  wiki + 'Andhadhun',
  'E',
  'music',
  'Which instrument does Akash play in Andhadhun?',
  'Piano',
  ['Violin', 'Flute', 'Guitar'],
  'Ayushmann Khurrana plays a pianist based in Pune.',
)
film(
  wiki + 'Dabangg',
  'E',
  'title',
  'Which film first introduced the police officer Chulbul Pandey?',
  'Dabangg',
  ['Wanted', 'Bodyguard', 'Ready'],
  'Salman Khan took on the role of Chulbul Pandey in Dabangg in 2010.',
)
film(
  wiki + 'Bajirao_Mastani',
  'H',
  'adaptation',
  'Which Marathi novel inspired the 2015 film Bajirao Mastani?',
  'Rau',
  ['Panipat', 'Mrityunjay', 'Yayati'],
  'Sanjay Leela Bhansali adapted N. S. Inamdar’s novel Rau.',
)
film(
  wiki + 'Padmaavat',
  'E',
  'cast',
  'Who plays Alauddin Khilji in Padmaavat?',
  'Ranveer Singh',
  ['Shahid Kapoor', 'Ranbir Kapoor', 'Vicky Kaushal'],
  'Ranveer Singh plays the sultan who attacks Padmavati’s kingdom.',
)
film(
  wiki + 'Piku',
  'E',
  'cast',
  'Who stars as Piku Banerjee in Piku?',
  'Deepika Padukone',
  ['Kangana Ranaut', 'Alia Bhatt', 'Vidya Balan'],
  'Deepika stars alongside Amitabh Bachchan and Irrfan Khan.',
)
film(
  wiki + 'Kahaani',
  'M',
  'location',
  'Which festival fills the streets of Kolkata during Kahaani?',
  'Durga Puja',
  ['Diwali', 'Eid', 'Holi'],
  'Vidya Bagchi searches for her husband during Durga Puja.',
)
film(
  wiki + 'Swades',
  'M',
  'character',
  'In Swades, where does Mohan work before he returns to India?',
  'NASA',
  ['Google', 'Microsoft', 'The World Bank'],
  'Mohan manages a NASA project that measures precipitation.',
)
film(
  wiki + 'Vicky_Donor',
  'M',
  'credits',
  'Which film marked Ayushmann Khurrana’s acting debut in Hindi cinema?',
  'Vicky Donor',
  ['Dum Laga Ke Haisha', 'Nautanki Saala!', 'Bareilly Ki Barfi'],
  'Ayushmann Khurrana starred with Yami Gautam in Vicky Donor in 2012.',
)
film(
  wiki + 'Tamasha_(2015_film)',
  'M',
  'location',
  'On which island do Ved and Tara meet in Tamasha?',
  'Corsica',
  ['Bali', 'Ibiza', 'Santorini'],
  'While on holiday in Corsica, they agree to keep their identities secret.',
)
film(
  wiki + 'Wake_Up_Sid',
  'M',
  'director',
  'Who directed Ranbir Kapoor in Wake Up Sid?',
  'Ayan Mukerji',
  ['Imtiaz Ali', 'Anurag Basu', 'Karan Johar'],
  'Ayan Mukerji wrote and directed the 2009 Mumbai coming-of-age film.',
)
film(
  wiki + 'Neerja',
  'E',
  'plot',
  'What is Neerja Bhanot’s job on the hijacked plane in Neerja?',
  'Flight attendant',
  ['Pilot', 'Flight engineer', 'Air marshal'],
  'Neerja leads the cabin crew on the flight.',
)
film(
  wiki + 'Chennai_Express',
  'M',
  'location',
  'From which city does Rahul set out in Chennai Express?',
  'Mumbai',
  ['Delhi', 'Hyderabad', 'Kolkata'],
  'Rahul boards the train in Mumbai and ends up travelling to Rameswaram.',
)
film(
  wiki + 'Yeh_Jawaani_Hai_Deewani',
  'E',
  'character',
  'What is Kabir Thapar’s nickname in Yeh Jawaani Hai Deewani?',
  'Bunny',
  ['Sid', 'Bittu', 'Rocky'],
  'Naina falls for Kabir, known to his friends as Bunny, on a trek.',
)
film(
  wiki + 'Rockstar_(2011_film)',
  'E',
  'music',
  'What stage name does Janardhan adopt in Rockstar?',
  'Jordan',
  ['Johnny', 'Jackson', 'Jai'],
  'The film opens with Jordan performing in Italy before going back to his student days.',
)
film(
  wiki + 'Raazi',
  'M',
  'adaptation',
  'Which book was adapted into Raazi?',
  'Calling Sehmat',
  ['The White Tiger', 'The Guide', 'The Blue Umbrella'],
  'The film is based on Calling Sehmat, a novel by Harinder Sikka.',
)
film(
  wiki + 'Lage_Raho_Munna_Bhai',
  'E',
  'plot',
  'In Lage Raho Munna Bhai, whose visions inspire Munna to change his ways?',
  'Mahatma Gandhi',
  ['Bhagat Singh', 'Jawaharlal Nehru', 'Subhas Chandra Bose'],
  'Munna uses what he learns from Gandhi to help others.',
)
film(
  wiki + 'Hera_Pheri_(2000_film)',
  'E',
  'character',
  'In Hera Pheri (2000), who is Raju and Shyam’s landlord?',
  'Baburao',
  ['Kachra Seth', 'Kabira', 'Khamba'],
  'The tenants and their landlord Baburao get caught up in a misdirected ransom call.',
)
film(
  wiki + 'Andaz_Apna_Apna',
  'E',
  'title',
  'Which comedy pairs Aamir Khan and Salman Khan as Amar and Prem?',
  'Andaz Apna Apna',
  ['Partner', 'Judwaa', 'Hera Pheri'],
  'Amar and Prem are two daydreamers in Rajkumar Santoshi’s 1994 comedy.',
)
film(
  wiki + 'Rangeela_(1995_film)',
  'M',
  'music',
  'Who composed the music for Rangeela (1995)?',
  'A. R. Rahman',
  ['Anu Malik', 'Nadeem–Shravan', 'Jatin–Lalit'],
  'Rangeela was A. R. Rahman’s first original Hindi film soundtrack.',
)
film(
  wiki + 'Satya_(1998_film)',
  'H',
  'credits',
  'Who co-wrote Satya (1998) with Saurabh Shukla?',
  'Anurag Kashyap',
  ['Vishal Bhardwaj', 'Anurag Basu', 'Abhinav Kashyap'],
  'Anurag Kashyap and Saurabh Shukla wrote the film for director Ram Gopal Varma.',
)

film(
  wiki + 'Black_(2005_film)',
  'M',
  'character',
  'In Black (2005), how is Debraj connected to Michelle?',
  'He is her teacher',
  ['He is her uncle', 'He is her doctor', 'He is her neighbour'],
  'Amitabh Bachchan plays the teacher of Rani Mukerji’s character Michelle.',
)
film(
  wiki + 'Devdas_(2002_Hindi_film)',
  'M',
  'adaptation',
  'In what language was the original novel Devdas written?',
  'Bengali',
  ['Hindi', 'Marathi', 'Urdu'],
  'Sarat Chandra Chattopadhyay’s Bengali novel was published in 1917.',
)
film(
  wiki + 'Deewaar',
  'M',
  'credits',
  'Which writer duo created the story of Deewaar (1975)?',
  'Salim–Javed',
  ['Abbas–Mustan', 'Raj & DK', 'Jatin–Lalit'],
  'Salim Khan and Javed Akhtar wrote the story for director Yash Chopra.',
)
film(
  wiki + 'Don_(1978_film)',
  'E',
  'cast',
  'Who plays both Don and his lookalike Vijay in the 1978 film Don?',
  'Amitabh Bachchan',
  ['Dharmendra', 'Shashi Kapoor', 'Vinod Khanna'],
  'Amitabh plays a crime boss and the street performer who takes his place.',
)
film(
  wiki + 'Pyaasa',
  'M',
  'character',
  'What is Vijay trying to get published in Guru Dutt’s Pyaasa?',
  'Poems',
  ['A newspaper', 'A travel guide', 'A cookbook'],
  'Vijay is an Urdu poet who struggles to find a publisher.',
)
film(
  wiki + 'Guide_(film)',
  'M',
  'adaptation',
  'Who wrote the novel behind Dev Anand’s film Guide?',
  'R. K. Narayan',
  ['Ruskin Bond', 'Mulk Raj Anand', 'Khushwant Singh'],
  'R. K. Narayan published The Guide in 1958.',
)
film(
  wiki + 'Anand_(1971_film)',
  'E',
  'cast',
  'Who plays the title role in Anand (1971)?',
  'Rajesh Khanna',
  ['Amitabh Bachchan', 'Sanjeev Kumar', 'Rishi Kapoor'],
  'Rajesh Khanna plays Anand in Hrishikesh Mukherjee’s film.',
)
film(
  wiki + 'Chupke_Chupke_(film)',
  'M',
  'plot',
  'In Chupke Chupke (1975), what job does professor Parimal pretend to have?',
  'Driver',
  ['Cook', 'Gardener', 'Tailor'],
  'Dharmendra’s character is a botany professor posing as a chauffeur.',
)
film(
  wiki + 'Amar_Akbar_Anthony',
  'E',
  'title',
  'Which film follows three brothers raised in Hindu, Muslim and Christian homes?',
  'Amar Akbar Anthony',
  ['Sholay', 'Deewaar', 'Don'],
  'The brothers grow up apart after being separated as children.',
)

film(
  wiki + 'M.S._Dhoni:_The_Untold_Story',
  'E',
  'sport',
  'Who plays MS Dhoni in the 2016 biopic The Untold Story?',
  'Sushant Singh Rajput',
  ['Ranveer Singh', 'Varun Dhawan', 'Shahid Kapoor'],
  'Sushant Singh Rajput stars as the Indian cricket captain in Neeraj Pandey’s film.',
)
film(
  wiki + '83_(film)',
  'E',
  'sport',
  'Which historic sporting victory is at the heart of the film 83?',
  'Cricket World Cup',
  ['Hockey World Cup', 'Davis Cup', 'Thomas Cup'],
  'The film follows Kapil Dev’s team as India wins the 1983 Cricket World Cup.',
)
film(
  wiki + 'Bala_(2019_film)',
  'E',
  'plot',
  'What is Ayushmann Khurrana’s character struggling to hide in Bala?',
  'Hair loss',
  ['A tattoo', 'A broken tooth', 'A scar'],
  'Bala is a young man from Kanpur dealing with premature baldness.',
)
film(
  wiki + 'Secret_Superstar',
  'E',
  'music',
  'How does the aspiring singer in Secret Superstar share her music?',
  'YouTube videos',
  ['Radio broadcasts', 'Concert tours', 'Cassette tapes'],
  'She conceals her identity while posting singing videos on YouTube.',
)
film(
  wiki + 'English_Vinglish',
  'E',
  'cast',
  'Who plays Shashi, the entrepreneur who takes English lessons in English Vinglish?',
  'Sridevi',
  ['Rekha', 'Madhuri Dixit', 'Tabu'],
  'Sridevi plays Shashi Godbole, who runs a small food business.',
)
film(
  wiki + 'Gangs_of_Wasseypur',
  'M',
  'plot',
  'Which industry is at the centre of the gang rivalry in Gangs of Wasseypur?',
  'Coal mining',
  ['Diamond cutting', 'Cotton weaving', 'Oil refining'],
  'The film follows families caught up in Dhanbad’s coal mafia.',
)
film(
  wiki + 'Haider_(film)',
  'M',
  'adaptation',
  'Which Shakespeare play inspired Vishal Bhardwaj’s Haider?',
  'Hamlet',
  ['Macbeth', 'Othello', 'King Lear'],
  'Shahid Kapoor plays the lead in Bhardwaj’s version of Hamlet.',
)
film(
  wiki + 'The_Lunchbox',
  'E',
  'title',
  'In which film does Ila’s misdelivered lunch reach the accountant Saajan?',
  'The Lunchbox',
  ['Piku', 'Chef', 'Hindi Medium'],
  'A delivery mix-up by Mumbai’s dabbawalas brings the two strangers together.',
)
film(
  wiki + 'Maqbool',
  'M',
  'adaptation',
  'Which Shakespeare tragedy gets a Mumbai underworld setting in Maqbool?',
  'Macbeth',
  ['Hamlet', 'Othello', 'Julius Caesar'],
  'Irrfan Khan takes the lead in this adaptation of Macbeth.',
)
film(
  wiki + 'Masaan',
  'M',
  'location',
  'Which city is the main setting of Masaan?',
  'Varanasi',
  ['Lucknow', 'Patna', 'Kolkata'],
  'Neeraj Ghaywan’s film follows intersecting lives in Varanasi.',
)
film(
  wiki + 'Singham',
  'E',
  'cast',
  'Who plays police officer Bajirao Singham in Rohit Shetty’s Singham?',
  'Ajay Devgn',
  ['Akshay Kumar', 'Salman Khan', 'Sunny Deol'],
  'Ajay Devgn took on the role in the 2011 Hindi remake of Singam.',
)
film(
  wiki + 'Bhool_Bhulaiyaa_2',
  'E',
  'character',
  'What name does Ruhaan use when posing as a psychic in Bhool Bhulaiyaa 2?',
  'Rooh Baba',
  ['Circuit', 'Virus', 'Choocha'],
  'Kartik Aaryan’s character pretends to be the ghost expert Rooh Baba.',
)
film(
  wiki + 'Gadar:_Ek_Prem_Katha',
  'E',
  'character',
  'What does Tara Singh do for a living in Gadar: Ek Prem Katha?',
  'Truck driver',
  ['Farmer', 'Police officer', 'Train driver'],
  'Tara is a truck driver who falls in love with Sakina.',
)
film(
  wiki + 'Munna_Bhai_M.B.B.S.',
  'E',
  'title',
  'In which comedy does a Mumbai gangster enrol in medical college?',
  'Munna Bhai M.B.B.S.',
  ['Hera Pheri', 'Welcome', 'Dhamaal'],
  'Munna pretends to be a doctor before deciding to become one.',
)
film(
  wiki + 'Jo_Jeeta_Wohi_Sikandar',
  'E',
  'sport',
  'Which race decides the college rivalry in Jo Jeeta Wohi Sikandar?',
  'Cycling',
  ['Swimming', 'Motor racing', 'Sprinting'],
  'The annual sports contest finishes with a cycle race through the hills.',
)
film(
  wiki + 'Hum_Aapke_Hain_Koun..!',
  'E',
  'cast',
  'In Hum Aapke Hain Koun, who stars opposite Salman Khan?',
  'Madhuri Dixit',
  ['Juhi Chawla', 'Karisma Kapoor', 'Kajol'],
  'Salman Khan and Madhuri Dixit lead the 1994 family drama.',
)
film(
  wiki + 'Saajan',
  'H',
  'character',
  'What pen name does Aman use for his poetry in Saajan?',
  'Sagar',
  ['Badal', 'Sahil', 'Aakash'],
  'Aman publishes his poems as Sagar, while Aakash is his childhood friend.',
)
film(
  wiki + 'Aashiqui_2',
  'E',
  'cast',
  'Who stars opposite Aditya Roy Kapur in Aashiqui 2?',
  'Shraddha Kapoor',
  ['Parineeti Chopra', 'Alia Bhatt', 'Disha Patani'],
  'Shraddha Kapoor and Aditya Roy Kapur lead Mohit Suri’s musical drama.',
)
film(
  wiki + 'Super_30_(film)',
  'E',
  'character',
  'In Super 30, what subject does Anand Kumar teach?',
  'Maths',
  ['Physics', 'English', 'History'],
  'Hrithik Roshan plays the Patna mathematician Anand Kumar.',
)
film(
  wiki + 'Animal_(2023_Indian_film)',
  'M',
  'director',
  'Who directed Ranbir Kapoor in Animal (2023)?',
  'Sandeep Reddy Vanga',
  ['Ayan Mukerji', 'Anurag Kashyap', 'Atlee'],
  'Sandeep Reddy Vanga also edited the film.',
)
film(
  wiki + 'Hindi_Medium',
  'E',
  'plot',
  'What are the parents trying to secure for their daughter in Hindi Medium?',
  'School admission',
  ['A film role', 'A passport', 'A sports medal'],
  'The couple want her to attend a prestigious English-medium school.',
)
film(
  wiki + 'Mimi_(2021_Hindi_film)',
  'E',
  'cast',
  'Who plays the title character in Mimi (2021)?',
  'Kriti Sanon',
  ['Kiara Advani', 'Bhumi Pednekar', 'Kriti Kharbanda'],
  'Kriti Sanon plays a young woman who becomes a surrogate mother.',
)
film(
  wiki + 'Dear_Zindagi',
  'E',
  'character',
  'What is Shah Rukh Khan’s profession in Dear Zindagi?',
  'Psychologist',
  ['Photographer', 'Film director', 'Architect'],
  'He plays a psychologist who helps a young cinematographer rethink her life.',
)
film(
  'https://www.hindustantimes.com/bollywood/30-years-of-maine-pyar-kiya-bhagyashree-thanks-salman-khan-and-fans-for-the-love-check-out-7-lesser-known-facts/story-ipEkkboIsfG79LOF7W2TEJ.html',
  'E',
  'plot',
  'Which bird carries love letters between Prem and Suman in Maine Pyar Kiya?',
  'Pigeon',
  ['Parrot', 'Myna', 'Sparrow'],
  'Their winged messenger is a white pigeon named Handsome.',
  'maine-pyar-kiya',
)
film(
  yrf + 'detective-byomkesh-bakshy',
  'M',
  'location',
  'Which decade does Detective Byomkesh Bakshy! recreate in Calcutta?',
  '1940s',
  ['1920s', '1930s', '1950s'],
  'The young detective takes on his first case in Calcutta during World War II.',
)
film(
  wiki + 'Chandu_Champion',
  'E',
  'sport',
  'In Chandu Champion, which sport earns Murlikant Petkar a Paralympic gold medal?',
  'Swimming',
  ['Archery', 'Table tennis', 'Weightlifting'],
  'Petkar wins the 50-metre freestyle at the 1972 Paralympics.',
)
film(
  yrf + 'mere-dad-ki-maruti',
  'E',
  'character',
  'In Mere Dad Ki Maruti, who was supposed to receive the car Sameer loses?',
  'His sister',
  ['His mother', 'His girlfriend', 'His brother'],
  'Sameer borrows the car for a date. His father bought it for his sister’s wedding.',
)
film(
  excel + 'luck-by-chance-2/',
  'M',
  'director',
  'Who directed Farhan Akhtar and Konkona Sen Sharma in Luck by Chance?',
  'Zoya Akhtar',
  ['Reema Kagti', 'Nitya Mehra', 'Kiran Rao'],
  'Zoya Akhtar directed the film. Farhan also co-produced it with Ritesh Sidhwani.',
)
film(
  'https://www.netflix.com/title/80097687',
  'E',
  'location',
  'In Airlift, which country does Akshay Kumar’s character help Indians escape from?',
  'Kuwait',
  ['Libya', 'Yemen', 'Lebanon'],
  'He plays an Indian businessman living in Kuwait when Iraq invades in 1990.',
  'airlift',
)
film(
  yrf + 'ishaqzaade',
  'M',
  'music',
  'Who composed the songs for Ishaqzaade?',
  'Amit Trivedi',
  ['Pritam', 'Vishal Bhardwaj', 'Shantanu Moitra'],
  'Amit Trivedi composed the music for Habib Faisal’s 2012 romance.',
)
film(
  wiki + 'Bhediya_(film)',
  'E',
  'plot',
  'What is Bhaskar sent to build through a forest in Bhediya?',
  'A road',
  ['A railway line', 'A power line', 'A pipeline'],
  'Bhaskar is a road contractor on assignment in Arunachal Pradesh.',
)
film(
  'https://www.berlinale.de/en/2015/programme/201504112.html',
  'M',
  'title',
  'In which film does Pari set out to find Shah Rukh Khan to help her brother see again?',
  'Dhanak',
  ['Stanley Ka Dabba', 'I Am Kalam', 'Chillar Party'],
  'A poster gives Pari the idea that the star can help her younger brother Chotu.',
  'dhanak',
)
film(
  yrf + 'bank-chor',
  'E',
  'cast',
  'Who plays Champak, the hapless robber in Bank Chor?',
  'Riteish Deshmukh',
  ['Vivek Oberoi', 'Arshad Warsi', 'Kunal Kemmu'],
  'Riteish Deshmukh plays Champak, while Vivek Oberoi plays the CBI officer on his trail.',
)
