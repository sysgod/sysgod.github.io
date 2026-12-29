// Schemes to begin with: each is a text, so it opens as a linked scheme that can be changed on the board and in the text.
export const GRAPH_TEMPLATES = [
  { id: "loop", label: "Цикл игры", about: "блок-схема", script: `flowchart LR
  menu[Меню] --> level[Уровень]
  level --> win{Победа?}
  win -->|да| reward([Награда])
  win -->|нет| retry([Ещё раз])
  reward --> upgrade[Улучшения]
  upgrade --> menu
  retry --> level` },
  { id: "decision", label: "Решение", about: "блок-схема", script: `flowchart TD
  start([Начало]) --> check{Всё готово?}
  check -->|да| ship[Выпускаем]
  check -->|нет| fix[Доделываем]
  fix --> check
  ship --> finish([Конец])` },
  { id: "groups", label: "Блоки с группами", about: "блок-схема", script: `flowchart TB
  subgraph client [Клиент]
    ui[Экраны] --> logic[Логика]
  end
  subgraph server [Сервер]
    api[API] --> db[(База)]
  end
  logic -->|запрос| api` },
  { id: "sequence", label: "Вход игрока", about: "последовательность", script: `sequenceDiagram
  actor P as Игрок
  participant G as Игра
  participant S as Сервер
  P->>G: Открыть
  G->>S: Кто это?
  alt знакомый
    S-->>G: Сохранение
  else новый
    S-->>G: Пустой профиль
  end
  G-->>P: Лобби` },
  { id: "state", label: "Состояния врага", about: "состояния", script: `stateDiagram-v2
  [*] --> Idle
  state "Стоит" as Idle
  state "Бежит" as Chase
  state "Бьёт" as Attack
  Idle --> Chase : увидел
  Chase --> Attack : рядом
  Attack --> Chase : далеко
  Chase --> Idle : потерял
  Attack --> [*] : погиб` },
  { id: "class", label: "Классы", about: "классы", script: `classDiagram
  class Item {
    +string id
    +int price
    +Buy()
  }
  class Weapon {
    +int damage
  }
  class Armor {
    +int defence
  }
  Item <|-- Weapon
  Item <|-- Armor
  Inventory "1" o-- "*" Item : хранит` },
  { id: "er", label: "Таблицы базы", about: "ER", script: `erDiagram
  PLAYER ||--o{ SESSION : начинает
  PLAYER ||--o{ PURCHASE : платит
  PLAYER {
    string id PK
    string country
    date created
  }
  SESSION {
    int id PK
    string player FK
    int seconds
  }
  PURCHASE {
    int id PK
    string player FK
    float price
  }` },
  { id: "gantt", label: "План выпуска", about: "план по датам", script: `gantt
  title План выпуска
  section Прототип
  Механика :a1, 2027-01-11, 7d
  Проверка :a2, after a1, 3d
  section Производство
  Арт      :b1, after a2, 14d
  Уровни   :b2, after a2, 10d
  Сборка   :milestone, after b1, 0d` },
  { id: "mind", label: "Карта мыслей", about: "карта мыслей", script: `mindmap
  root((Игра))
    Бой
      Оружие
      Враги
    Мета
      Улучшения
      Задания
    Деньги
      Реклама
      Наборы` },
  { id: "journey", label: "Путь игрока", about: "путь", script: `journey
  title Первый день игрока
  section Начало
    Открыл игру: 4: Игрок
    Обучение: 3: Игрок
  section Игра
    Первая победа: 5: Игрок
    Первая реклама: 2: Игрок` },
  { id: "quadrant", label: "Польза и труд", about: "четыре квадрата", script: `quadrantChart
  title Что делать первым
  x-axis Мало труда --> Много труда
  y-axis Мало пользы --> Много пользы
  quadrant-1 Большие дела
  quadrant-2 Делать сейчас
  quadrant-3 Потом
  quadrant-4 Не делать
  Новый экран: [0.3, 0.7]
  Переписать всё: [0.85, 0.4]` },
  { id: "components", label: "Компоненты", about: "PlantUML", script: `@startuml
actor "Игрок" as player
package "Игра" as game {
  component "Интерфейс" as ui
  component "Правила" as rules
}
database "Сохранения" as saves
player --> ui
ui --> rules : ход
rules --> saves : запись
@enduml` },
  { id: "activity", label: "Действия", about: "PlantUML", script: `@startuml
start
:Собрать уровень;
if (Бот прошёл?) then (да)
  :Поставить в игру;
else (нет)
  :Поправить;
endif
stop
@enduml` },
  { id: "sql", label: "Таблицы из SQL", about: "SQL", script: `CREATE TABLE players (
  id INT PRIMARY KEY,
  name VARCHAR(40) NOT NULL
);
CREATE TABLE scores (
  id INT PRIMARY KEY,
  player_id INT REFERENCES players(id),
  points INT
);` },
  { id: "cloud", label: "Облако", about: "Terraform", script: `resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"
  tags = { Name = "Сеть", env = "prod" }
}
resource "aws_subnet" "app" {
  vpc_id     = aws_vpc.main.id
  cidr_block = "10.0.1.0/24"
}
resource "aws_lb" "front" {
  subnets = [aws_subnet.app.id]
  tags = { env = "prod" }
}
resource "aws_instance" "game" {
  count         = 2
  instance_type = "t3.medium"
  subnet_id     = aws_subnet.app.id
  depends_on    = [aws_lb.front]
  tags = { env = "prod" }
}
resource "aws_s3_bucket" "saves" {
  tags = { env = "prod" }
}
resource "aws_lambda_function" "report" {
  environment { variables = { BUCKET = aws_s3_bucket.saves.id } }
  tags = { env = "test" }
}` },
  { id: "csv", label: "Команда из таблицы", about: "CSV с правилами", script: `# label: %name%\\n%role%
# style: shape=rounded;fillColor=%color%
# connect: {"from":"manager","to":"name","invert":true}
name,role,manager,color
Аня,Продюсер,,#ffe066
Боря,Программист,Аня,#a5d8ff
Вера,Художник,Аня,#fcc2d7
Гоша,Тестер,Боря,#b2f2bb` },
];
export const templateOf = id => GRAPH_TEMPLATES.find(template => template.id === id);
