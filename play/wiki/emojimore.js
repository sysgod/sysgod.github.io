// More emoji than emoji.js holds, English words for the ones it has, and the colour of skin. "sign word word|sign word"; a sign that
// emoji.js knows only gets more words.
const ENGLISH = `😂 joke tears|🙂 smile|😎 sunglasses|🥳 birthday|🤯 mind blown|💪 muscle|🤝 deal handshake|✌️ victory peace|👉 right point|👇 down point|☝️ up point
|🖐 hand palm|🧠 brain mind|👤 user|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|💔 broken heart|🔥 hot|🌟 star glow|💯 hundred perfect
|☑️ box check|❗ exclamation important|⛔ forbidden|🚫 no ban|🔴 red circle|🟠 orange circle|🟡 yellow circle|🟢 green circle|🔵 blue circle|🟣 purple circle|⚫ black circle
|⚪ white circle|🔺 up triangle|🔻 down triangle|➕ plus add|➖ minus|➡️ right arrow|⬅️ left arrow|⬆️ up arrow|⬇️ down arrow|🔄 refresh repeat|🎮 gamepad|🕹 joystick|🎯 dart
|🥇 gold first medal|🥈 silver second medal|🥉 bronze third medal|🎉 party|🎈 balloon|🎨 palette paint|🖌 brush|🎬 movie film|🎥 camera film|📷 camera photo|🎵 note song
|🎧 headphones|🔊 sound loud|🔇 mute silent|🎤 microphone|💻 laptop computer|🖥 desktop monitor|⌨️ keyboard|🖱 mouse|📦 package|🔨 hammer|🔬 microscope science|🧱 brick block
|📍 place pin|📎 clip attach|📄 paper|📃 paper|📑 tabs|🗂 index folders|🗃 archive|📋 list clipboard|🗓 calendar|⏰ alarm remind|⏳ hourglass wait|⌛ hourglass|🕐 clock hour
|📉 falling chart|📊 bar chart report|💵 dollar cash|💳 credit card|🏪 store|🏢 office|🏭 factory|🏗 construction|🗺 map|✈️ plane flight|🚗 car|🚚 truck delivery|⛵ boat sail
|⚓ anchor|🔓 unlock open|🛡 shield safe|🏹 bow arrow|💣 bomb|🧨 dynamite|👑 crown king|🐉 dragon|🦄 unicorn|🐶 dog|🦊 fox|🐻 bear|🐼 panda|🐸 frog|🦝 raccoon|🐵 monkey|🐔 chicken
|🐧 penguin|🦆 duck|🐝 bee|🐢 turtle slow|🐙 octopus|🐟 fish|🌲 pine tree|🌳 tree|🌵 cactus|🌸 flower blossom|🌻 sunflower|🍀 luck clover|🍎 apple|🍌 banana|🍓 strawberry|🍋 lemon
|🍕 pizza|🍔 burger|🍩 donut|🍪 cookie|🍰 cake|🍺 beer|🌞 sun|🌙 moon night|☁️ cloud|❄️ snow winter|🌈 rainbow|💧 drop water|🌊 wave sea|🎄 christmas tree|🎃 pumpkin halloween
|🎅 santa|💭 thought|📣 megaphone announce|📢 loudspeaker announce|🔕 mute bell|📬 mailbox|📞 call phone|👁 eye|🏁 finish flag|🚩 flag red|🏳️ white flag|🧭 compass|🧹 broom clean
|🩹 patch bandage fix|🧲 magnet|🪄 magic wand|🎓 education graduate|🧑‍💻 developer programmer|🧑‍🎨 artist designer|⚔️ swords fight|🐱 kitten`;
const MORE = `🙌 ура руки hooray hands|🤞 удача пальцы luck fingers|👌 хорошо окей okay|🤙 звони call me|✋ стоп рука stop hand|🫶 любовь руки heart hands|🙋 я вопрос raise hand me|🤷 не знаю shrug
|🤦 ой лицо facepalm|🏃 бег быстро run|🚶 идти walk|💃 танец dance|🧘 спокойно йога calm yoga|👶 малыш ребёнок baby|🧒 ребёнок child kid|👩 женщина woman|👨 мужчина man|🧓 пожилой старый old
|👮 полиция police|👷 строитель рабочий builder worker|🕵️ сыщик детектив detective|🧙 маг волшебник wizard|🦸 герой hero|🥷 ниндзя ninja|🧟 зомби zombie|👻 призрак ghost|👽 инопланетянин alien
|💀 череп смерть skull dead|👾 монстр пиксели invader monster|😅 неловко пот sweat|😇 ангел angel|🤩 восторг звёзды wow|😜 шутка язык joke|🤗 обнимаю hug|🤫 тихо секрет quiet secret|😐 всё равно neutral
|🙄 закатил глаза eyeroll|😬 ой grimace|😭 плачу cry|😤 злой пар angry|🥶 холодно cold|🥵 жарко hot|🤒 болен sick|🤓 умник nerd|🤡 клоун clown|💩 какашка poop|🫡 есть слушаюсь salute
|🐭 мышь mouse|🐰 кролик заяц rabbit|🐯 тигр tiger|🦁 лев lion|🐮 корова cow|🐷 свинья pig|🐨 коала koala|🐺 волк wolf|🦅 орёл eagle|🦉 сова owl|🦇 летучая мышь bat|🐴 лошадь horse|🦋 бабочка butterfly
|🐌 улитка медленно snail slow|🐞 божья коровка ladybug|🐍 змея snake|🦖 динозавр dinosaur|🐳 кит whale|🐬 дельфин dolphin|🦈 акула shark|🦀 краб crab|🦐 креветка shrimp|🐘 слон elephant
|🦒 жираф giraffe|🦘 кенгуру kangaroo|🐪 верблюд camel|🦔 ёж hedgehog|🦦 выдра otter|🦥 ленивец sloth|🐿️ белка squirrel|🪿 гусь goose|🦢 лебедь swan|🦜 попугай parrot|🌹 роза rose|🌷 тюльпан tulip
|🍁 клён осень autumn|🍄 гриб mushroom|🌍 планета|🪐 планета сатурн planet|☄️ комета comet|🌋 вулкан volcano|🏔️ гора mountain|🏝️ остров пляж island beach|🏕️ лагерь поход camp|🏰 замок крепость castle
|🗼 башня tower|🌃 ночь город night city|🍇 виноград grapes|🍉 арбуз watermelon|🍊 апельсин orange|🍍 ананас pineapple|🥝 киви kiwi|🥑 авокадо avocado|🥕 морковь carrot|🌽 кукуруза corn|🍞 хлеб bread
|🧀 сыр cheese|🥚 яйцо egg|🍣 суши sushi|🍜 лапша суп noodles|🍦 мороженое ice cream|🍫 шоколад chocolate|🍬 конфета candy|🍭 леденец lollipop|🍯 мёд honey|🍵 чай tea|🥤 напиток drink|🍷 вино wine
|🥂 тост бокалы cheers|⚽ футбол football|🏀 баскетбол basketball|🏈 регби american football|🎾 теннис tennis|🏐 волейбол volleyball|🎱 бильярд billiards|🏓 пинг-понг ping pong|🥊 бокс boxing|🎣 рыбалка fishing
|🎿 лыжи ski|🏆 победитель winner|🎖 медаль medal|🎫 билет ticket|🎪 цирк circus|🎭 театр theatre|🎸 гитара guitar|🥁 барабан drum|🎹 пианино piano|🃏 карта джокер joker card|♟️ шахматы пешка chess
|🚲 велосипед bike|🛵 мотороллер scooter|🏎 гонка race car|🚌 автобус bus|🚑 скорая ambulance|🚒 пожарная fire truck|🚜 трактор tractor|🚁 вертолёт helicopter|🛸 тарелка нло ufo|🚢 корабль ship
|🛰 спутник satellite|⌚ часы watch|📺 телевизор tv|📻 радио radio|🔋 батарея battery|🔌 вилка plug|🕯 свеча candle|🧯 огнетушитель extinguisher|💸 траты деньги spend money|🧾 чек receipt|🪜 лестница ladder
|⛏ кирка шахта pickaxe mine|🪓 топор axe|🔩 болт bolt|⛓ цепь chain|🧬 днк dna|🔭 телескоп telescope|💉 укол syringe|💊 таблетка pill|🩺 врач доктор doctor|🚪 дверь door|🛏 кровать bed|🚽 туалет toilet
|🧸 мишка игрушка teddy toy|🧵 нитка тема thread|🧶 пряжа yarn|👕 футболка shirt|👟 кроссовки shoes|🎒 рюкзак backpack|👓 очки glasses|💍 кольцо ring|💄 помада lipstick|☂️ зонт umbrella|🎀 бант bow ribbon
|📰 новости газета news|🏷 метка ярлык label tag|✂️ ножницы вырезать scissors cut|🖊 ручка pen|📐 треугольник измерить measure|📏 линейка ruler|🗄 шкаф архив cabinet|🔖 закладка bookmark|📈 растёт up
|♻️ переработка recycle|✳️ звёздочка|🆕 новое new|🆗 окей ok|🆘 помощь help sos|🔝 верх top|🔜 скоро soon|💤 сон спать sleep|♾️ бесконечность infinity|➗ делить divide|✖️ умножить multiply|❕ внимание
|⏸ пауза pause|▶️ играть старт play|⏹ стоп stop|⏭ дальше next|🔀 случайно вперемешку shuffle|🔁 повтор repeat|🔉 тише звук sound|🔆 ярче bright|📶 сеть сигнал signal|🟥 красный red square
|🟧 оранжевый orange square|🟨 жёлтый yellow square|🟩 зелёный green square|🟦 синий blue square|🟪 фиолетовый purple square|⬛ чёрный black square|⬜ белый white square|🏴 чёрный флаг black flag
|🇷🇺 россия russia|🇺🇸 сша америка usa|🇩🇪 германия germany|🇫🇷 франция france|🇪🇸 испания spain|🇮🇹 италия italy|🇧🇷 бразилия brazil|🇯🇵 япония japan|🇨🇳 китай china|🇰🇷 корея korea|🇹🇷 турция turkey
|🇬🇧 англия британия britain|🇺🇦 украина ukraine|🇵🇱 польша poland|🇰🇿 казахстан kazakhstan|🇮🇳 индия india|🇨🇾 кипр cyprus|🇷🇸 сербия serbia`;
const read = text => text.replace(/\n/g, "").split("|").map(entry => {
  const [sign, ...words] = entry.split(" ");
  return { sign, words };
});
export const MORE_EMOJI = read(MORE);
export const ENGLISH_WORDS = new Map(read(ENGLISH).map(entry => [entry.sign, entry.words]));

// ---------------- the colour of skin ----------------
const TONES = ["", "🏻", "🏼", "🏽", "🏾", "🏿"];
export const TONE_NAMES = ["Обычный", "Светлый", "Светловатый", "Средний", "Темноватый", "Тёмный"];
export const TONE_SIGNS = TONES.map(tone => `✋${tone}`);
const HAS_TONE = /^\p{Emoji_Modifier_Base}/u;
export const mayHaveTone = sign => HAS_TONE.test(sign);
// "👍" + 3 -> "👍🏽"; the mark "draw as a picture" gives its place to the colour, a joined sign gets it after its first person.
export function withTone(sign, tone) {
  if (!tone || !HAS_TONE.test(sign)) {
    return sign;
  }
  const [first, ...rest] = [...sign];
  return first + TONES[tone] + rest.filter((letter, index) => !(index === 0 && letter === "\ufe0f")).join("");
}
