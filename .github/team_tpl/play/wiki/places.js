// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Places of a table: "Офис, Rua Augusta 5, Лиссабон (38.72, -9.14)". The words are what people read, the numbers at the end are the point.
// Cities are found in our own list, no map service is asked: it would learn where people look (spec WK-03 «Карта»). A street is not in the
// list: its city gives the point, an exact one comes from a pasted map link, from typed numbers or from a press on the map.
// Russian name | English name | latitude | longitude. The names without a Russian one come from the public list of time zones (tzdata).
const CITY_LINES = "Москва|Moscow|55.75|37.62;Санкт-Петербург|Saint Petersburg|59.94|30.31;Новосибирск|Novosibirsk|55.03|82.92" + ";"
  + "Екатеринбург|Yekaterinburg|56.84|60.61;Казань|Kazan|55.79|49.12;Нижний Новгород|Nizhny Novgorod|56.33|44.00" + ";"
  + "Челябинск|Chelyabinsk|55.16|61.40;Самара|Samara|53.20|50.15;Омск|Omsk|54.99|73.37;Ростов-на-Дону|Rostov-on-Don|47.23|39.70" + ";"
  + "Уфа|Ufa|54.74|55.97;Красноярск|Krasnoyarsk|56.01|92.87;Воронеж|Voronezh|51.67|39.18;Пермь|Perm|58.01|56.25" + ";"
  + "Волгоград|Volgograd|48.71|44.51;Краснодар|Krasnodar|45.04|38.98;Саратов|Saratov|51.53|46.03;Тюмень|Tyumen|57.15|65.53" + ";"
  + "Ижевск|Izhevsk|56.85|53.20;Иркутск|Irkutsk|52.29|104.30;Хабаровск|Khabarovsk|48.48|135.08;Владивосток|Vladivostok|43.12|131.89" + ";"
  + "Ярославль|Yaroslavl|57.63|39.87;Томск|Tomsk|56.49|84.95;Калининград|Kaliningrad|54.71|20.51;Сочи|Sochi|43.60|39.73" + ";"
  + "Мурманск|Murmansk|68.97|33.08;Архангельск|Arkhangelsk|64.54|40.54;Якутск|Yakutsk|62.03|129.73" + ";"
  + "Петропавловск-Камчатский|Petropavlovsk-Kamchatsky|53.04|158.65;Минск|Minsk|53.90|27.57;Гомель|Gomel|52.43|30.98" + ";"
  + "Брест|Brest|52.10|23.70;Киев|Kyiv|50.45|30.52;Харьков|Kharkiv|49.99|36.23;Одесса|Odesa|46.48|30.73;Днепр|Dnipro|48.46|35.04" + ";"
  + "Львов|Lviv|49.84|24.03;Кишинёв|Chisinau|47.01|28.86;Тбилиси|Tbilisi|41.72|44.79;Батуми|Batumi|41.64|41.64" + ";"
  + "Ереван|Yerevan|40.18|44.51;Баку|Baku|40.41|49.87;Алматы|Almaty|43.24|76.95;Астана|Astana|51.17|71.43" + ";"
  + "Ташкент|Tashkent|41.30|69.24;Самарканд|Samarkand|39.65|66.96;Бишкек|Bishkek|42.87|74.59;Душанбе|Dushanbe|38.56|68.77" + ";"
  + "Ашхабад|Ashgabat|37.95|58.38;Вильнюс|Vilnius|54.69|25.28;Рига|Riga|56.95|24.11;Таллин|Tallinn|59.44|24.75" + ";"
  + "Хельсинки|Helsinki|60.17|24.94;Стокгольм|Stockholm|59.33|18.07;Гётеборг|Gothenburg|57.71|11.97;Мальмё|Malmo|55.60|13.00" + ";"
  + "Осло|Oslo|59.91|10.75;Берген|Bergen|60.39|5.32;Копенгаген|Copenhagen|55.68|12.57;Рейкьявик|Reykjavik|64.15|-21.94" + ";"
  + "Варшава|Warsaw|52.23|21.01;Краков|Krakow|50.06|19.94;Вроцлав|Wroclaw|51.11|17.04;Гданьск|Gdansk|54.35|18.65" + ";"
  + "Прага|Prague|50.08|14.44;Брно|Brno|49.20|16.61;Братислава|Bratislava|48.15|17.11;Будапешт|Budapest|47.50|19.04" + ";"
  + "Вена|Vienna|48.21|16.37;Зальцбург|Salzburg|47.80|13.04;Берлин|Berlin|52.52|13.40;Гамбург|Hamburg|53.55|9.99" + ";"
  + "Мюнхен|Munich|48.14|11.58;Кёльн|Cologne|50.94|6.96;Франкфурт|Frankfurt|50.11|8.68;Штутгарт|Stuttgart|48.78|9.18" + ";"
  + "Дюссельдорф|Dusseldorf|51.23|6.77;Лейпциг|Leipzig|51.34|12.37;Цюрих|Zurich|47.37|8.54;Женева|Geneva|46.20|6.14" + ";"
  + "Амстердам|Amsterdam|52.37|4.90;Роттердам|Rotterdam|51.92|4.48;Брюссель|Brussels|50.85|4.35;Люксембург|Luxembourg|49.61|6.13" + ";"
  + "Париж|Paris|48.86|2.35;Лион|Lyon|45.76|4.84;Марсель|Marseille|43.30|5.37;Ницца|Nice|43.70|7.27;Бордо|Bordeaux|44.84|-0.58" + ";"
  + "Лондон|London|51.51|-0.13;Манчестер|Manchester|53.48|-2.24;Бирмингем|Birmingham|52.49|-1.90;Эдинбург|Edinburgh|55.95|-3.19" + ";"
  + "Глазго|Glasgow|55.86|-4.25;Дублин|Dublin|53.35|-6.26;Лиссабон|Lisbon|38.72|-9.14;Порту|Porto|41.15|-8.61;Фару|Faro|37.02|-7.93" + ";"
  + "Мадрид|Madrid|40.42|-3.70;Барселона|Barcelona|41.39|2.17;Валенсия|Valencia|39.47|-0.38;Севилья|Seville|37.39|-5.98" + ";"
  + "Малага|Malaga|36.72|-4.42;Рим|Rome|41.90|12.50;Милан|Milan|45.46|9.19;Неаполь|Naples|40.85|14.27;Турин|Turin|45.07|7.69" + ";"
  + "Флоренция|Florence|43.77|11.26;Венеция|Venice|45.44|12.32;Афины|Athens|37.98|23.73;Салоники|Thessaloniki|40.64|22.94" + ";"
  + "Белград|Belgrade|44.79|20.45;Нови-Сад|Novi Sad|45.26|19.83;Загреб|Zagreb|45.81|15.98;Любляна|Ljubljana|46.06|14.51" + ";"
  + "Сараево|Sarajevo|43.86|18.41;Подгорица|Podgorica|42.44|19.26;Скопье|Skopje|42.00|21.43;Тирана|Tirana|41.33|19.82" + ";"
  + "София|Sofia|42.70|23.32;Варна|Varna|43.21|27.91;Бухарест|Bucharest|44.43|26.10;Клуж-Напока|Cluj-Napoca|46.77|23.59" + ";"
  + "Стамбул|Istanbul|41.01|28.98;Анкара|Ankara|39.93|32.86;Анталья|Antalya|36.90|30.71;Измир|Izmir|38.42|27.14" + ";"
  + "Никосия|Nicosia|35.19|33.38;Лимасол|Limassol|34.68|33.04;Валлетта|Valletta|35.90|14.51;Тель-Авив|Tel Aviv|32.09|34.78" + ";"
  + "Иерусалим|Jerusalem|31.77|35.21;Хайфа|Haifa|32.79|34.99;Бейрут|Beirut|33.89|35.50;Амман|Amman|31.95|35.93" + ";"
  + "Дамаск|Damascus|33.51|36.29;Багдад|Baghdad|33.31|44.37;Тегеран|Tehran|35.69|51.39;Эр-Рияд|Riyadh|24.71|46.68" + ";"
  + "Джидда|Jeddah|21.49|39.19;Дубай|Dubai|25.20|55.27;Абу-Даби|Abu Dhabi|24.45|54.38;Доха|Doha|25.29|51.53" + ";"
  + "Эль-Кувейт|Kuwait City|29.38|47.98;Маскат|Muscat|23.59|58.41;Каир|Cairo|30.04|31.24;Александрия|Alexandria|31.20|29.92" + ";"
  + "Тунис|Tunis|36.81|10.18;Алжир|Algiers|36.75|3.06;Касабланка|Casablanca|33.57|-7.59;Марракеш|Marrakesh|31.63|-8.00" + ";"
  + "Дакар|Dakar|14.72|-17.47;Аккра|Accra|5.60|-0.19;Лагос|Lagos|6.52|3.38;Абуджа|Abuja|9.08|7.40;Аддис-Абеба|Addis Ababa|9.03|38.74" + ";"
  + "Найроби|Nairobi|-1.29|36.82;Кампала|Kampala|0.35|32.58;Дар-эс-Салам|Dar es Salaam|-6.79|39.21;Киншаса|Kinshasa|-4.44|15.27" + ";"
  + "Луанда|Luanda|-8.84|13.23;Йоханнесбург|Johannesburg|-26.20|28.05;Кейптаун|Cape Town|-33.92|18.42" + ";"
  + "Антананариву|Antananarivo|-18.88|47.51;Карачи|Karachi|24.86|67.00;Лахор|Lahore|31.55|74.34;Исламабад|Islamabad|33.68|73.05" + ";"
  + "Дели|Delhi|28.61|77.21;Мумбаи|Mumbai|19.08|72.88;Бангалор|Bangalore|12.97|77.59;Хайдарабад|Hyderabad|17.39|78.49" + ";"
  + "Ченнаи|Chennai|13.08|80.27;Калькутта|Kolkata|22.57|88.36;Пуна|Pune|18.52|73.86;Гоа|Goa|15.49|73.83;Коломбо|Colombo|6.93|79.86" + ";"
  + "Катманду|Kathmandu|27.72|85.32;Дакка|Dhaka|23.81|90.41;Янгон|Yangon|16.87|96.20;Бангкок|Bangkok|13.76|100.50" + ";"
  + "Пхукет|Phuket|7.88|98.39;Чиангмай|Chiang Mai|18.79|98.98;Ханой|Hanoi|21.03|105.85;Хошимин|Ho Chi Minh City|10.82|106.63" + ";"
  + "Нячанг|Nha Trang|12.24|109.19;Пномпень|Phnom Penh|11.56|104.92;Куала-Лумпур|Kuala Lumpur|3.14|101.69" + ";"
  + "Сингапур|Singapore|1.35|103.82;Джакарта|Jakarta|-6.21|106.85;Бали|Bali|-8.65|115.22;Манила|Manila|14.60|120.98" + ";"
  + "Гонконг|Hong Kong|22.32|114.17;Шэньчжэнь|Shenzhen|22.54|114.06;Гуанчжоу|Guangzhou|23.13|113.26;Шанхай|Shanghai|31.23|121.47" + ";"
  + "Пекин|Beijing|39.90|116.41;Чэнду|Chengdu|30.57|104.07;Ханчжоу|Hangzhou|30.27|120.16;Тайбэй|Taipei|25.03|121.57" + ";"
  + "Сеул|Seoul|37.57|126.98;Пусан|Busan|35.18|129.08;Токио|Tokyo|35.68|139.69;Осака|Osaka|34.69|135.50;Киото|Kyoto|35.01|135.77" + ";"
  + "Саппоро|Sapporo|43.06|141.35;Улан-Батор|Ulaanbaatar|47.89|106.91;Сидней|Sydney|-33.87|151.21;Мельбурн|Melbourne|-37.81|144.96" + ";"
  + "Брисбен|Brisbane|-27.47|153.03;Перт|Perth|-31.95|115.86;Аделаида|Adelaide|-34.93|138.60;Окленд|Auckland|-36.85|174.76" + ";"
  + "Веллингтон|Wellington|-41.29|174.78;Нью-Йорк|New York|40.71|-74.01;Лос-Анджелес|Los Angeles|34.05|-118.24" + ";"
  + "Сан-Франциско|San Francisco|37.77|-122.42;Сиэтл|Seattle|47.61|-122.33;Чикаго|Chicago|41.88|-87.63;Бостон|Boston|42.36|-71.06" + ";"
  + "Вашингтон|Washington|38.91|-77.04;Майами|Miami|25.76|-80.19;Остин|Austin|30.27|-97.74;Даллас|Dallas|32.78|-96.80" + ";"
  + "Хьюстон|Houston|29.76|-95.37;Денвер|Denver|39.74|-104.99;Лас-Вегас|Las Vegas|36.17|-115.14;Атланта|Atlanta|33.75|-84.39" + ";"
  + "Филадельфия|Philadelphia|39.95|-75.17;Сан-Диего|San Diego|32.72|-117.16;Портленд|Portland|45.52|-122.68" + ";"
  + "Торонто|Toronto|43.65|-79.38;Монреаль|Montreal|45.50|-73.57;Ванкувер|Vancouver|49.28|-123.12;Оттава|Ottawa|45.42|-75.70" + ";"
  + "Калгари|Calgary|51.05|-114.07;Мехико|Mexico City|19.43|-99.13;Гвадалахара|Guadalajara|20.67|-103.35;Канкун|Cancun|21.16|-86.85" + ";"
  + "Гавана|Havana|23.11|-82.37;Панама|Panama City|8.98|-79.52;Сан-Хосе|San Jose|9.93|-84.08;Богота|Bogota|4.71|-74.07" + ";"
  + "Медельин|Medellin|6.24|-75.58;Кито|Quito|-0.18|-78.47;Лима|Lima|-12.05|-77.04;Каракас|Caracas|10.48|-66.90" + ";"
  + "Ла-Пас|La Paz|-16.50|-68.15;Сантьяго|Santiago|-33.45|-70.67;Буэнос-Айрес|Buenos Aires|-34.60|-58.38" + ";"
  + "Монтевидео|Montevideo|-34.90|-56.16;Асунсьон|Asuncion|-25.26|-57.58;Сан-Паулу|Sao Paulo|-23.55|-46.63" + ";"
  + "Рио-де-Жанейро|Rio de Janeiro|-22.91|-43.17;Бразилиа|Brasilia|-15.79|-47.88;Салвадор|Salvador|-12.97|-38.50" + ";"
  + "Форталеза|Fortaleza|-3.73|-38.52;Манаус|Manaus|-3.12|-60.02;Гонолулу|Honolulu|21.31|-157.86;Анкоридж|Anchorage|61.22|-149.90" + ";"
  + "|Andorra|42.50|1.52;|Kabul|34.52|69.20;|Antigua|17.05|-61.80;|Anguilla|18.20|-63.07;|Cordoba|-31.40|-64.18;|Salta|-24.78|-65.42" + ";"
  + "|Jujuy|-24.18|-65.30;|Tucuman|-26.82|-65.22;|Catamarca|-28.47|-65.78;|La Rioja|-29.43|-66.85;|San Juan|-31.53|-68.52" + ";"
  + "|Mendoza|-32.88|-68.82;|San Luis|-33.32|-66.35;|Rio Gallegos|-51.63|-69.22;|Ushuaia|-54.80|-68.30;|Pago Pago|-14.27|-170.70" + ";"
  + "|Lord Howe|-31.55|159.08;|Macquarie|-54.50|158.95;|Hobart|-42.88|147.32;|Broken Hill|-31.95|141.45;|Lindeman|-20.27|149.00" + ";"
  + "|Darwin|-12.47|130.83;|Eucla|-31.72|128.87;|Aruba|12.50|-69.97;|Mariehamn|60.10|19.95;|Barbados|13.10|-59.62" + ";"
  + "|Ouagadougou|12.37|-1.52;|Bahrain|26.38|50.58;|Bujumbura|-3.38|29.37;|Porto-Novo|6.48|2.62;|Bermuda|32.28|-64.77" + ";"
  + "|Brunei|4.93|114.92;|Kralendijk|12.15|-68.27;|Noronha|-3.85|-32.42;|Belem|-1.45|-48.48;|Recife|-8.05|-34.90" + ";"
  + "|Araguaina|-7.20|-48.20;|Maceio|-9.67|-35.72;|Campo Grande|-20.45|-54.62;|Cuiaba|-15.58|-56.08;|Santarem|-2.43|-54.87" + ";"
  + "|Porto Velho|-8.77|-63.90;|Boa Vista|2.82|-60.67;|Eirunepe|-6.67|-69.87;|Rio Branco|-9.97|-67.80;|Nassau|25.08|-77.35" + ";"
  + "|Thimphu|27.47|89.65;|Gaborone|-24.65|25.92;|Belize|17.50|-88.20;|St Johns|47.57|-52.72;|Halifax|44.65|-63.60" + ";"
  + "|Glace Bay|46.20|-59.95;|Moncton|46.10|-64.78;|Goose Bay|53.33|-60.42;|Blanc-Sablon|51.42|-57.12;|Iqaluit|63.73|-68.47" + ";"
  + "|Atikokan|48.75|-91.62;|Winnipeg|49.88|-97.15;|Resolute|74.68|-94.82;|Rankin Inlet|62.82|-92.07;|Regina|50.40|-104.65" + ";"
  + "|Swift Current|50.28|-107.83;|Edmonton|53.55|-113.47;|Cambridge Bay|69.10|-105.05;|Inuvik|68.33|-133.72;|Creston|49.10|-116.52" + ";"
  + "|Dawson Creek|55.77|-120.23;|Fort Nelson|58.80|-122.70;|Whitehorse|60.72|-135.05;|Dawson|64.07|-139.42;|Cocos|-12.17|96.92" + ";"
  + "|Lubumbashi|-11.67|27.47;|Bangui|4.37|18.58;|Abidjan|5.32|-4.03;|Rarotonga|-21.23|-159.77;|Coyhaique|-45.57|-72.07" + ";"
  + "|Punta Arenas|-53.15|-70.92;|Easter|-27.15|-109.43;|Douala|4.05|9.70;|Urumqi|43.80|87.58;|Cape Verde|14.92|-23.52" + ";"
  + "|Curacao|12.18|-69.00;|Christmas|-10.42|105.72;|Djibouti|11.60|43.15;|Dominica|15.30|-61.40;|Santo Domingo|18.47|-69.90" + ";"
  + "|Guayaquil|-2.17|-79.83;|Galapagos|-0.90|-89.60;|El Aaiun|27.15|-13.20;|Asmara|15.33|38.88;|Ceuta|35.88|-5.32" + ";"
  + "|Canary|28.10|-15.40;|Fiji|-18.13|178.42;|Stanley|-51.70|-57.85;|Chuuk|7.42|151.78;|Pohnpei|6.97|158.22;|Kosrae|5.32|162.98" + ";"
  + "|Faroe|62.02|-6.77;|Libreville|0.38|9.45;|Grenada|12.05|-61.75;|Cayenne|4.93|-52.33;|Guernsey|49.45|-2.53;|Nuuk|64.18|-51.73" + ";"
  + "|Danmarkshavn|76.77|-18.67;|Scoresbysund|70.48|-21.97;|Thule|76.57|-68.78;|Banjul|13.47|-16.65;|Conakry|9.52|-13.72" + ";"
  + "|Guadeloupe|16.23|-61.53;|Malabo|3.75|8.78;|South Georgia|-54.27|-36.53;|Guatemala|14.63|-90.52;|Guam|13.47|144.75" + ";"
  + "|Bissau|11.85|-15.58;|Guyana|6.80|-58.17;|Tegucigalpa|14.10|-87.22;|Port-au-Prince|18.53|-72.33;|Pontianak|-0.03|109.33" + ";"
  + "|Makassar|-5.12|119.40;|Jayapura|-2.53|140.70;|Isle of Man|54.15|-4.47;|Chagos|-7.33|72.42;|Jamaica|17.97|-76.78" + ";"
  + "|Tarawa|1.42|173.00;|Kanton|-2.78|-171.72;|Kiritimati|1.87|-157.33;|Comoro|-11.68|43.27;|St Kitts|17.30|-62.72" + ";"
  + "|Pyongyang|39.02|125.75;|Cayman|19.30|-81.38;|Qyzylorda|44.80|65.47;|Qostanay|53.20|63.62;|Aqtobe|50.28|57.17;|Aqtau|44.52|50.27" + ";"
  + "|Atyrau|47.12|51.93;|Oral|51.22|51.35;|Vientiane|17.97|102.60;|St Lucia|14.02|-61.00;|Vaduz|47.15|9.52;|Monrovia|6.30|-10.78" + ";"
  + "|Maseru|-29.47|27.50;|Tripoli|32.90|13.18;|Majuro|7.15|171.20;|Kwajalein|9.08|167.33;|Bamako|12.65|-8.00;|Hovd|48.02|91.65" + ";"
  + "|Saipan|15.20|145.75;|Nouakchott|18.10|-15.95;|Mauritius|-20.17|57.50;|Maldives|4.17|73.50;|Blantyre|-15.78|35.00" + ";"
  + "|Merida|20.97|-89.62;|Monterrey|25.67|-100.32;|Matamoros|25.83|-97.50;|Chihuahua|28.63|-106.08;|Ciudad Juarez|31.73|-106.48" + ";"
  + "|Ojinaga|29.57|-104.42;|Mazatlan|23.22|-106.42;|Bahia Banderas|20.80|-105.25;|Hermosillo|29.07|-110.97;|Kuching|1.55|110.33" + ";"
  + "|Maputo|-25.97|32.58;|Windhoek|-22.57|17.10;|Noumea|-22.27|166.45;|Niamey|13.52|2.12;|Norfolk|-29.05|167.97" + ";"
  + "|Managua|12.15|-86.28;|Nauru|-0.52|166.92;|Niue|-19.02|-169.92;|Chatham|-43.95|-176.55;|Tahiti|-17.53|-149.57" + ";"
  + "|Marquesas|-9.00|-139.50;|Gambier|-23.13|-134.95;|Port Moresby|-9.50|147.17;|Bougainville|-6.22|155.57;|Miquelon|47.05|-56.33" + ";"
  + "|Pitcairn|-25.07|-130.08;|Puerto Rico|18.47|-66.10;|Madeira|32.63|-16.90;|Azores|37.73|-25.67;|Palau|7.33|134.48" + ";"
  + "|Reunion|-20.87|55.47;|Simferopol|44.95|34.10;|Kirov|58.60|49.65;|Astrakhan|46.35|48.05;|Ulyanovsk|54.33|48.40" + ";"
  + "|Barnaul|53.37|83.75;|Novokuznetsk|53.75|87.12;|Chita|52.05|113.47;|Khandyga|62.65|135.55;|Ust-Nera|64.55|143.22" + ";"
  + "|Magadan|59.57|150.80;|Sakhalin|46.97|142.70;|Srednekolymsk|67.47|153.72;|Anadyr|64.75|177.48;|Kigali|-1.95|30.07" + ";"
  + "|Guadalcanal|-9.53|160.20;|Mahe|-4.67|55.47;|Khartoum|15.60|32.53;|St Helena|-15.92|-5.70;|Longyearbyen|78.00|16.00" + ";"
  + "|Freetown|8.50|-13.25;|San Marino|43.92|12.47;|Mogadishu|2.07|45.37;|Paramaribo|5.83|-55.17;|Juba|4.85|31.62;|Sao Tome|0.33|6.73" + ";"
  + "|El Salvador|13.70|-89.20;|Mbabane|-26.30|31.10;|Grand Turk|21.47|-71.13;|Ndjamena|12.12|15.05;|Kerguelen|-49.35|70.22" + ";"
  + "|Lome|6.13|1.22;|Fakaofo|-9.37|-171.23;|Dili|-8.55|125.58;|Tongatapu|-21.13|-175.20;|Port of Spain|10.65|-61.52" + ";"
  + "|Funafuti|-8.52|179.22;|Midway|28.22|-177.37;|Wake|19.28|166.62;|Detroit|42.32|-83.03;|Louisville|38.25|-85.75" + ";"
  + "|Monticello|36.82|-84.83;|Indianapolis|39.77|-86.15;|Vincennes|38.67|-87.52;|Winamac|41.05|-86.60;|Vevay|38.73|-85.07" + ";"
  + "|Tell City|37.95|-86.75;|Menominee|45.10|-87.60;|Center|47.10|-101.28;|Boise|43.60|-116.20;|Phoenix|33.43|-112.07" + ";"
  + "|Juneau|58.30|-134.42;|Sitka|57.17|-135.30;|Metlakatla|55.12|-131.57;|Yakutat|59.53|-139.72;|Nome|64.50|-165.40" + ";"
  + "|Adak|51.87|-176.65;|St Vincent|13.15|-61.23;|Tortola|18.45|-64.62;|Efate|-17.67|168.42;|Wallis|-13.30|-176.17" + ";"
  + "|Apia|-13.83|-171.73;|Aden|12.75|45.20;|Mayotte|-12.78|45.23;|Lusaka|-15.42|28.28;|Harare|-17.83|31.05";

export const CITIES = CITY_LINES.split(";").map(line => {
  const [name, english, latitude, longitude] = line.split("|");
  return { name: name || english, english, latitude: Number(latitude), longitude: Number(longitude) };
});
const MOST_FOUND = 8;
const DIGITS = 5;
const POINT = /\s*\((-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)\)\s*$/;
const NUMBER = "(-?\\d{1,3}(?:\\.\\d+)?)";
const PAIR = new RegExp(`^\\s*${NUMBER}\\s*[,;\\s]\\s*${NUMBER}\\s*$`);
const LINK_PAIRS = [new RegExp(`@${NUMBER},${NUMBER}`), new RegExp(`!3d${NUMBER}!4d${NUMBER}`),
  new RegExp(`[?&](?:q|query|ll|center|daddr)=${NUMBER}(?:,|%2C)${NUMBER}`, "i"),
  new RegExp(`[?&]mlat=${NUMBER}&mlon=${NUMBER}`), new RegExp(`#map=\\d+/${NUMBER}/${NUMBER}`), new RegExp(`geo:${NUMBER},${NUMBER}`)];

const clean = text => String(text || "").toLowerCase().replaceAll("ё", "е").replace(/^(г\.|город)\s*/, "").replace(/\s+/g, " ").trim();
const isPoint = (latitude, longitude) => Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
const round = value => Number(Number(value).toFixed(DIGITS));

// The point of typed numbers "38.72, -9.14" or of a link to a map; null when there is none. Nothing is opened.
export function pointIn(text) {
  const words = String(text || "");
  const pair = words.match(PAIR) || (/^(https?|geo):/i.test(words.trim()) ? LINK_PAIRS.map(rule => words.match(rule)).find(Boolean) : null);
  if (!pair) {
    return null;
  }
  // One map writes the longitude first.
  const isTurned = /^https?:\/\/([^/]*\.)?yandex\./i.test(words.trim());
  const [latitude, longitude] = isTurned ? [Number(pair[2]), Number(pair[1])] : [Number(pair[1]), Number(pair[2])];
  return isPoint(latitude, longitude) ? { latitude: round(latitude), longitude: round(longitude) } : null;
}

export function findPlaces(text, limit = MOST_FOUND) {
  const words = clean(text);
  if (!words) {
    return [];
  }
  const rank = city => {
    const names = [clean(city.name), clean(city.english)];
    return names.includes(words) ? 0 : names.some(name => name.startsWith(words)) ? 1 : words.length > 2
      && names.some(name => name.includes(words)) ? 2 : 3;
  };
  return CITIES.map(city => ({ city, rank: rank(city) })).filter(entry => entry.rank < 3).sort((first,
    second) => first.rank - second.rank).slice(0, limit)
    .map(entry => entry.city);
}

// The city an address names in one of its parts: "Rua Augusta 5, Лиссабон".
function cityOf(text) {
  const parts = String(text || "").split(/[,;\n]/).map(clean).filter(Boolean).reverse();
  for (const part of parts) {
    const found = CITIES.find(city => clean(city.name) === part || clean(city.english) === part);
    if (found) {
      return found;
    }
  }
  return null;
}

// { name, latitude, longitude, isRough } of a cell. isRough: the cell has no numbers, only a known city; without a point both are null.
export function readPlace(cell) {
  const text = String(cell || "").trim();
  const match = text.match(POINT);
  const own = match && isPoint(Number(match[1]), Number(match[2])) ? { latitude: Number(match[1]), longitude: Number(match[2]) }
    : pointIn(text);
  const name = match ? text.slice(0, match.index).trim() : text;
  if (own) {
    return { name: name || `${own.latitude}, ${own.longitude}`, ...own, isRough: false };
  }
  const city = cityOf(text);
  return { name, latitude: city?.latitude ?? null, longitude: city?.longitude ?? null, isRough: !!city };
}

export function writePlace({ name, latitude, longitude }) {
  const words = String(name || "").replace(/[|\r\n]+/g, " ").replace(POINT, "").trim();
  return latitude === null || latitude === undefined ? words : `${words}${words ? " " : ""}(${round(latitude)}, ${round(longitude)})`;
}

const EARTH_KM = 6371;
const radians = degrees => degrees * Math.PI / 180;
export function distanceKm(first, second) {
  const [north, east] = [radians(second.latitude - first.latitude) / 2, radians(second.longitude - first.longitude) / 2];
  const share = Math.sin(north) ** 2 + Math.cos(radians(first.latitude)) * Math.cos(radians(second.latitude)) * Math.sin(east) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(share)));
}

export const nearestCity = point => CITIES.map(city => ({ ...city, km: distanceKm(point, city) })).sort((first,
  second) => first.km - second.km)[0];
