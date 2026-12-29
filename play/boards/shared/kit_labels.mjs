// Names of the added kits of shapes. A line of a service kit = "key|name|sign|group": the sign lies in glyphs.mjs, the group gives the
// colour. Only names here; outlines lie in kit_forms.mjs. Names belong to their owners and only tell what the shape stands for.
const services = (prefix, colors, text) => {
  const shapes = {};
  const looks = {};
  for (const line of text.trim().split("\n")) {
    const [key, label, glyph, group] = line.trim().split("|");
    shapes[`${prefix}_${key}`] = label;
    looks[`${prefix}_${key}`] = { glyph, color: colors[group] };
  }
  return { shapes, looks };
};

const AWS = services("aws", { c: "#e8590c", s: "#2f9e44", d: "#4263eb", n: "#7048e8", a: "#d6336c", x: "#c92a2a", m: "#0c8599",
  i: "#087f5b" }, `
  ec2|EC2|chip|c
  lambda|Lambda|lambda|c
  ecs|ECS|cubes|c
  eks|EKS|helm|c
  fargate|Fargate|container|c
  ecr|ECR|package|c
  beanstalk|Elastic Beanstalk|rocket|c
  lightsail|Lightsail|bolt|c
  batch|Batch|layers|c
  autoscaling|Auto Scaling|sync|c
  s3|S3|bucket|s
  ebs|EBS|disk|s
  efs|EFS|folder|s
  glacier|S3 Glacier|archive|s
  backup|Backup|backup|s
  storage_gateway|Storage Gateway|gateway|s
  rds|RDS|database|d
  aurora|Aurora|database_key|d
  dynamodb|DynamoDB|table|d
  elasticache|ElastiCache|cache|d
  redshift|Redshift|chart|d
  neptune|Neptune|graph|d
  documentdb|DocumentDB|file|d
  vpc|VPC|region|n
  subnet|Подсеть VPC|subnet|n
  elb|Elastic Load Balancing|balance|n
  cloudfront|CloudFront|globe|n
  route53|Route 53|pin|n
  api_gateway|API Gateway|api|n
  nat|NAT Gateway|gateway|n
  igw|Internet Gateway|cloud|n
  direct_connect|Direct Connect|link|n
  transit_gateway|Transit Gateway|mesh|n
  vpn|Site-to-Site VPN|lock|n
  sqs|SQS|queue|a
  sns|SNS|topic|a
  eventbridge|EventBridge|bus|a
  step_functions|Step Functions|flow|a
  mq|Amazon MQ|stream|a
  ses|SES|mail|a
  iam|IAM|badge|x
  cognito|Cognito|users|x
  kms|KMS|key|x
  secrets|Secrets Manager|lock|x
  waf|WAF|firewall|x
  shield|Shield|shield|x
  guardduty|GuardDuty|eye|x
  cloudwatch|CloudWatch|gauge|m
  cloudtrail|CloudTrail|log|m
  cloudformation|CloudFormation|tree|m
  config|Config|gear|m
  systems_manager|Systems Manager|tools|m
  kinesis|Kinesis|stream|i
  athena|Athena|search|i
  glue|Glue|plug|i
  emr|EMR|mesh|i
  opensearch|OpenSearch|filter|i
  quicksight|QuickSight|trend|i
  sagemaker|SageMaker|brain|i
  bedrock|Bedrock|spark|i
  rekognition|Rekognition|picture|i
  polly|Polly|mic|i
  codebuild|CodeBuild|tools|m
  codepipeline|CodePipeline|branch|m
  iot_core|IoT Core|sensor|i
  gamelift|GameLift|game|c`);

const AZURE = services("azure", { c: "#1c7ed6", s: "#2f9e44", d: "#4263eb", n: "#7048e8", a: "#d6336c", x: "#e8590c", m: "#0c8599" }, `
  vm|Virtual Machines|machine|c
  functions|Functions|bolt|c
  app_service|App Service|globe|c
  aks|Kubernetes Service|helm|c
  container_instances|Container Instances|container|c
  container_apps|Container Apps|cubes|c
  container_registry|Container Registry|package|c
  batch|Batch|layers|c
  scale_sets|VM Scale Sets|sync|c
  blob|Blob Storage|bucket|s
  files|Files|folder|s
  disks|Managed Disks|disk|s
  data_lake|Data Lake Storage|water|s
  backup|Backup|backup|s
  sql|SQL Database|database|d
  cosmos|Cosmos DB|graph|d
  postgres|Database for PostgreSQL|database_key|d
  redis|Cache for Redis|cache|d
  synapse|Synapse Analytics|chart|d
  vnet|Virtual Network|region|n
  subnet|Подсеть VNet|subnet|n
  load_balancer|Load Balancer|balance|n
  app_gateway|Application Gateway|gateway|n
  front_door|Front Door|door|n
  dns|DNS|pin|n
  vpn_gateway|VPN Gateway|lock|n
  expressroute|ExpressRoute|link|n
  cdn|CDN|globe|n
  firewall|Firewall|firewall|x
  bastion|Bastion|terminal|x
  entra|Entra ID|users|x
  key_vault|Key Vault|key|x
  defender|Defender for Cloud|shield|x
  sentinel|Sentinel|eye|x
  service_bus|Service Bus|bus|a
  event_hubs|Event Hubs|stream|a
  event_grid|Event Grid|topic|a
  logic_apps|Logic Apps|flow|a
  api_management|API Management|api|a
  monitor|Monitor|gauge|m
  log_analytics|Log Analytics|log|m
  devops|DevOps|branch|m
  policy|Policy|badge|m
  resource_group|Группа ресурсов|layers|m
  data_factory|Data Factory|move|a
  databricks|Databricks|mesh|a
  machine_learning|Machine Learning|brain|a
  openai|Azure OpenAI|spark|a
  cognitive_search|AI Search|search|a
  iot_hub|IoT Hub|sensor|a`);

const GOOGLE = services("gcp", { c: "#1c7ed6", s: "#2f9e44", n: "#7048e8", x: "#e03131", a: "#e8590c", m: "#0c8599" }, `
  compute|Compute Engine|chip|c
  functions|Cloud Functions|lambda|c
  run|Cloud Run|play|c
  gke|Kubernetes Engine|helm|c
  app_engine|App Engine|rocket|c
  artifact_registry|Artifact Registry|package|c
  storage|Cloud Storage|bucket|s
  persistent_disk|Persistent Disk|disk|s
  filestore|Filestore|folder|s
  sql|Cloud SQL|database|s
  spanner|Spanner|globe|s
  bigtable|Bigtable|table|s
  firestore|Firestore|file|s
  memorystore|Memorystore|cache|s
  vpc|VPC Network|region|n
  subnet|Подсеть Google|subnet|n
  load_balancing|Cloud Load Balancing|balance|n
  cdn|Cloud CDN|cloud|n
  dns|Cloud DNS|pin|n
  nat|Cloud NAT|gateway|n
  vpn|Cloud VPN|lock|n
  interconnect|Cloud Interconnect|link|n
  armor|Cloud Armor|shield|x
  iam|Google IAM|badge|x
  kms|Cloud KMS|key|x
  secret_manager|Secret Manager|lock|x
  security_center|Security Command Center|eye|x
  pubsub|Pub/Sub|topic|a
  tasks|Cloud Tasks|queue|a
  scheduler|Cloud Scheduler|schedule|a
  workflows|Workflows|flow|a
  api_gateway|Google API Gateway|api|a
  apigee|Apigee|plug|a
  bigquery|BigQuery|search|a
  dataflow|Dataflow|stream|a
  dataproc|Dataproc|mesh|a
  composer|Cloud Composer|tree|a
  looker|Looker|trend|a
  vertex|Vertex AI|brain|a
  gemini|Gemini API|spark|a
  vision|Vision AI|picture|a
  speech|Speech-to-Text|mic|a
  translation|Cloud Translation|translate|a
  monitoring|Cloud Monitoring|gauge|m
  logging|Cloud Logging|log|m
  build|Cloud Build|tools|m
  project|Проект Google Cloud|layers|m`);

const KUBERNETES = services("k8s", { w: "#1c7ed6", n: "#7048e8", c: "#2f9e44", a: "#e8590c", m: "#495057" }, `
  pod|Pod|cube|w
  deployment|Deployment|sync|w
  replicaset|ReplicaSet|cubes|w
  statefulset|StatefulSet|layers|w
  daemonset|DaemonSet|gear|w
  job|Job|play|w
  cronjob|CronJob|schedule|w
  service|Service|network|n
  ingress|Ingress|gateway|n
  endpoint|Endpoints|topic|n
  network_policy|NetworkPolicy|firewall|n
  configmap|ConfigMap|file|c
  secret|Secret|lock|c
  volume|Volume|disk|c
  pvc|PersistentVolumeClaim|database|c
  pv|PersistentVolume|bucket|c
  storage_class|StorageClass|archive|c
  namespace|Namespace|region|m
  node|Node|server|m
  control_plane|Control plane|helm|m
  api_server|API server|api|m
  scheduler|Scheduler|calendar|m
  controller|Controller manager|tools|m
  etcd|etcd|database_key|m
  kubelet|kubelet|robot|m
  kube_proxy|kube-proxy|router|m
  hpa|HorizontalPodAutoscaler|trend|a
  role|Role|badge|a
  service_account|ServiceAccount|user|a
  crd|CustomResourceDefinition|code|a
  quota|ResourceQuota|quota|a`);

const EDGE = services("edge", { f: "#e8590c", v: "#0c8599" }, `
  cf_workers|Cloudflare Workers|bolt|f
  cf_pages|Cloudflare Pages|file|f
  cf_r2|Cloudflare R2|bucket|f
  cf_d1|Cloudflare D1|database|f
  cf_kv|Cloudflare KV|table|f
  cf_durable|Durable Objects|cube|f
  cf_queues|Cloudflare Queues|queue|f
  cf_cdn|Cloudflare CDN|globe|f
  cf_dns|Cloudflare DNS|pin|f
  cf_waf|Cloudflare WAF|firewall|f
  cf_ddos|Защита от DDoS|shield|f
  cf_access|Cloudflare Access|badge|f
  cf_tunnel|Cloudflare Tunnel|link|f
  cf_stream|Cloudflare Stream|video|f
  cf_images|Cloudflare Images|picture|f
  cf_ai|Workers AI|brain|f
  cf_turnstile|Turnstile|eye|f
  vm_esxi|VMware ESXi|server|v
  vm_vcenter|vCenter|gauge|v
  vm_machine|Виртуальная машина VMware|machine|v
  vm_vsan|vSAN|disk|v
  vm_nsx|NSX|mesh|v
  vm_cluster|Кластер vSphere|cubes|v
  vm_datastore|Datastore|database|v
  vm_vswitch|vSwitch|switch|v
  vm_vmotion|vMotion|move|v
  vm_horizon|Horizon|desktop|v
  vm_tanzu|Tanzu|helm|v
  vm_aria|Aria|trend|v
  vm_resource_pool|Resource pool|layers|v`);

const CISCO = services("net", { n: "#1971c2", x: "#c92a2a", e: "#495057", w: "#0c8599" }, `
  router|Маршрутизатор Cisco|router|n
  switch|Коммутатор Cisco|switch|n
  switch_l3|Коммутатор третьего уровня|layers|n
  firewall|Межсетевой экран|firewall|x
  asa|Cisco ASA|shield|x
  ids|Обнаружение вторжений|eye|x
  vpn|Концентратор VPN|lock|x
  access_point|Точка доступа|wifi|w
  wlc|Контроллер Wi-Fi|antenna|w
  phone|IP-телефон|phone|e
  call_manager|Call Manager|chat|e
  server|Сервер сети|server|e
  storage|Сеть хранения|disk|e
  balancer|Балансировщик|balance|n
  modem|Модем|plug|n
  wan|Глобальная сеть|cloud|n
  internet|Интернет|globe|n
  desktop|Компьютер|desktop|e
  laptop|Ноутбук в сети|laptop|e
  printer|Принтер|printer|e
  camera|Камера|camera|e
  user|Пользователь сети|user|e
  office|Офис|building|e
  home|Дом|house|e
  bridge|Мост|link|n
  hub|Концентратор|topic|n`);

const SALES = services("crm", { s: "#1c7ed6" }, `
  sales|Sales Cloud|trend|s
  service|Service Cloud|chat|s
  marketing|Marketing Cloud|mail|s
  commerce|Commerce Cloud|cart|s
  experience|Experience Cloud|users|s
  data|Data Cloud|database|s
  einstein|Einstein|brain|s
  platform|Платформа Salesforce|cubes|s
  mulesoft|MuleSoft|plug|s
  tableau|Tableau|chart|s
  slack|Slack|topic|s
  account|Account|building|s
  contact|Contact|user|s
  lead|Lead|flag|s
  opportunity|Opportunity|money|s
  case|Case|archive|s
  flow|Flow|flow|s
  apex|Apex|code|s`);

const TECHNOLOGY = services("tech", { l: "#4263eb", d: "#2f9e44", o: "#e8590c", w: "#7048e8", g: "#d6336c" }, `
  javascript|JavaScript|=JS|l
  typescript|TypeScript|=TS|l
  python|Python|=Py|l
  java|Java|=Ja|l
  csharp|C#|=C#|l
  cpp|C++|=C++|l
  go|Go|=Go|l
  rust|Rust|=Rs|l
  kotlin|Kotlin|=Kt|l
  swift|Swift|=Sw|l
  php|PHP|=PHP|l
  ruby|Ruby|=Rb|l
  html|HTML|=HTML|w
  css|CSS|=CSS|w
  react|React|=Re|w
  vue|Vue|=Vue|w
  angular|Angular|=Ng|w
  svelte|Svelte|=Sv|w
  node|Node.js|=Node|w
  nginx|nginx|=Ngx|o
  docker|Docker|container|o
  git|Git|branch|o
  github|GitHub|=GH|o
  gitlab|GitLab|=GL|o
  jenkins|Jenkins|=Jk|o
  terraform|Terraform|=Tf|o
  ansible|Ansible|=An|o
  linux|Linux|terminal|o
  windows|Windows|=Win|o
  android|Android|=And|o
  ios|iOS|=iOS|o
  postgres|PostgreSQL|=Pg|d
  mysql|MySQL|=My|d
  sqlite|SQLite|=SQ|d
  mongodb|MongoDB|=Mo|d
  redis|Redis|=Rd|d
  elasticsearch|Elasticsearch|=Es|d
  kafka|Kafka|=Ka|d
  rabbitmq|RabbitMQ|=MQ|d
  graphql|GraphQL|=GQL|d
  grafana|Grafana|=Gr|o
  prometheus|Prometheus|=Pr|o
  unity|Unity|=U|g
  unreal|Unreal Engine|=UE|g
  godot|Godot|=Gd|g
  blender|Blender|=Bl|g
  figma|Figma|=Fi|g
  threejs|three.js|=3js|g
  webgl|WebGL|=GL|g
  steam|Steam|=St|g`);

export const KIT_LOOKS = { ...AWS.looks, ...AZURE.looks, ...GOOGLE.looks, ...KUBERNETES.looks, ...EDGE.looks, ...CISCO.looks,
  ...SALES.looks, ...TECHNOLOGY.looks };

// isRare: a kit is seen in the menus after somebody chose it; a search finds it at once.
export const DIAGRAM_KITS = {
  bpmn_tasks: { label: "BPMN: задачи и данные", isRare: true, shapes: {
    bpmn_task: "Задача", bpmn_send: "Отправить", bpmn_receive: "Получить", bpmn_manual: "Ручная задача", bpmn_rule: "Бизнес-правило",
    bpmn_script: "Скрипт", bpmn_call: "Вызов процесса", bpmn_subprocess: "Свёрнутый подпроцесс",
      bpmn_event_subprocess: "Событийный подпроцесс",
    bpmn_transaction: "Транзакция", bpmn_adhoc: "Свободный подпроцесс", bpmn_loop: "Задача с повтором", bpmn_parallel: "Параллельные копии",
    bpmn_sequential: "Копии по очереди", bpmn_compensation: "Задача отмены", bpmn_data: "Объект данных", bpmn_data_list: "Набор данных",
    bpmn_data_in: "Входные данные", bpmn_data_out: "Выходные данные", bpmn_store: "Хранилище данных", bpmn_note: "Пояснение BPMN",
    bpmn_group: "Группа", bpmn_conversation: "Общение", bpmn_choreography: "Хореография" } },
  bpmn_events: { label: "BPMN: события", isRare: true, shapes: {
    bpmn_start_message: "Начало: сообщение", bpmn_start_timer: "Начало: таймер", bpmn_start_condition: "Начало: условие",
    bpmn_start_signal: "Начало: сигнал", bpmn_start_many: "Начало: одно из событий", bpmn_start_all: "Начало: все события",
    bpmn_start_error: "Начало: ошибка", bpmn_start_escalation: "Начало: эскалация", bpmn_start_compensation: "Начало: отмена сделанного",
    bpmn_catch_message: "Ждать сообщение", bpmn_throw_message: "Послать сообщение", bpmn_catch_timer: "Ждать время",
    bpmn_catch_condition: "Ждать условие", bpmn_catch_signal: "Ждать сигнал", bpmn_throw_signal: "Послать сигнал",
    bpmn_catch_link: "Связь: сюда", bpmn_throw_link: "Связь: отсюда", bpmn_catch_error: "Поймать ошибку",
    bpmn_catch_escalation: "Поймать эскалацию", bpmn_throw_escalation: "Поднять эскалацию", bpmn_catch_cancel: "Поймать отказ",
    bpmn_catch_compensation: "Поймать отмену", bpmn_throw_compensation: "Отменить сделанное", bpmn_catch_many: "Ждать одно из событий",
    bpmn_catch_all: "Ждать все события", bpmn_throw_many: "Послать одно из событий", bpmn_soft_message: "Не прерывая: сообщение",
    bpmn_soft_timer: "Не прерывая: таймер", bpmn_soft_signal: "Не прерывая: сигнал", bpmn_end_message: "Конец: сообщение",
    bpmn_end_error: "Конец: ошибка", bpmn_end_escalation: "Конец: эскалация", bpmn_end_cancel: "Конец: отказ",
    bpmn_end_compensation: "Конец: отмена сделанного", bpmn_end_signal: "Конец: сигнал", bpmn_end_terminate: "Конец всего",
    bpmn_end_many: "Конец: несколько событий" } },
  bpmn_gates: { label: "BPMN: шлюзы", isRare: true, shapes: {
    bpmn_gate: "Шлюз без знака", bpmn_gate_event: "По событию", bpmn_gate_event_start: "По событию, начало",
    bpmn_gate_event_all: "По всем событиям", bpmn_gate_complex: "Сложный шлюз" } },
  uml_more: { label: "UML: ещё", isRare: true, shapes: {
    uml_usecase: "Случай использования", uml_boundary: "Граница системы", uml_state: "Состояние", uml_state_start: "Начальное состояние",
    uml_state_end: "Конечное состояние", uml_choice: "Выбор состояния", uml_fork: "Развилка", uml_fork_up: "Развилка стоя",
    uml_history: "История", uml_history_deep: "Глубокая история", uml_object: "Объект", uml_enum: "Перечисление",
    uml_interface_class: "Интерфейс классом", uml_abstract: "Абстрактный класс", uml_node: "Узел", uml_artifact: "Артефакт",
    uml_port: "Порт", uml_required: "Нужный интерфейс", uml_activation: "Полоса работы", uml_destroy: "Уничтожение",
    uml_fragment: "Фрагмент", uml_entity: "Сущность", uml_control: "Управление", uml_border: "Граница", uml_signal_send: "Послать сигнал",
    uml_signal_receive: "Принять сигнал", uml_collaboration: "Сотрудничество" } },
  callouts: { label: "Выноски и скобки", shapes: {
    callout: "Выноска с хвостом", callout_round: "Круглая выноска", callout_line: "Выноска с линией", callout_thought: "Мысль",
    bracket_left: "Квадратная скобка слева", bracket_right: "Квадратная скобка справа", brace_up: "Скобка сверху",
    brace_down: "Скобка снизу", brace_note: "Пояснение со скобкой" } },
  dfd: { label: "Потоки данных (DFD)", isRare: true, shapes: {
    dfd_process: "Процесс", dfd_process_box: "Процесс с номером", dfd_many: "Процесс из частей", dfd_store: "Хранилище",
    dfd_store_open: "Хранилище с номером", dfd_entity: "Внешняя сущность", dfd_entity_double: "Внешняя сущность, повтор",
    dfd_trust: "Граница доверия" } },
  vsm: { label: "Поток ценности (VSM)", isRare: true, shapes: {
    vsm_process: "Процесс производства", vsm_shared: "Общий процесс", vsm_data: "Данные процесса", vsm_factory: "Поставщик или клиент",
    vsm_inventory: "Запас", vsm_push: "Толкающая стрелка", vsm_pull: "Вытягивание", vsm_supermarket: "Супермаркет",
    vsm_buffer: "Страховой запас", vsm_fifo: "Очередь FIFO", vsm_truck: "Перевозка", vsm_kanban: "Канбан производства",
    vsm_kanban_move: "Канбан перемещения", vsm_kanban_post: "Почта канбан", vsm_signal: "Сигнальный канбан",
      vsm_control: "Управление заказами",
    vsm_level: "Выравнивание", vsm_kaizen: "Улучшение", vsm_operator: "Оператор", vsm_timeline: "Полоса времени",
    vsm_electronic: "Электронные данные", vsm_eyes: "Посмотреть на месте", vsm_cell: "Рабочая ячейка" } },
  aws: { label: "AWS", isRare: true, shapes: AWS.shapes },
  azure: { label: "Azure", isRare: true, shapes: AZURE.shapes },
  gcp: { label: "Google Cloud", isRare: true, shapes: GOOGLE.shapes },
  kubernetes: { label: "Kubernetes", isRare: true, shapes: KUBERNETES.shapes },
  edge: { label: "Cloudflare и VMware", isRare: true, shapes: EDGE.shapes },
  network: { label: "Сети (Cisco)", isRare: true, shapes: CISCO.shapes },
  crm: { label: "Salesforce", isRare: true, shapes: SALES.shapes },
  technology: { label: "Программы и языки", isRare: true, shapes: TECHNOLOGY.shapes },
  electric: { label: "Электрические цепи", isRare: true, shapes: {
    el_resistor: "Резистор", el_resistor_box: "Резистор прямоугольником", el_variable: "Переменный резистор", el_capacitor: "Конденсатор",
    el_capacitor_polar: "Полярный конденсатор", el_inductor: "Катушка", el_diode: "Диод", el_led: "Светодиод", el_zener: "Стабилитрон",
    el_transistor: "Транзистор NPN", el_transistor_pnp: "Транзистор PNP", el_mosfet: "Полевой транзистор", el_battery: "Батарея",
    el_source: "Источник тока", el_source_ac: "Переменный ток", el_ground: "Земля", el_switch: "Выключатель", el_button: "Кнопка в цепи",
    el_fuse: "Предохранитель", el_lamp: "Лампа", el_motor: "Мотор", el_voltmeter: "Вольтметр", el_ammeter: "Амперметр",
    el_transformer: "Трансформатор", el_relay: "Реле", el_opamp: "Усилитель", el_and: "Логическое И", el_or: "Логическое ИЛИ",
    el_not: "Логическое НЕ", el_nand: "И-НЕ", el_nor: "ИЛИ-НЕ", el_xor: "Исключающее ИЛИ", el_joint: "Соединение",
      el_antenna: "Антенна" } },
  plant: { label: "Производство", isRare: true, shapes: {
    pl_tank: "Бак", pl_vessel: "Сосуд под давлением", pl_column: "Колонна", pl_reactor: "Реактор с мешалкой", pl_pump: "Насос",
    pl_compressor: "Компрессор", pl_valve: "Клапан", pl_valve_control: "Управляемый клапан", pl_valve_check: "Обратный клапан",
    pl_exchanger: "Теплообменник", pl_filter: "Фильтр", pl_conveyor: "Лента", pl_robot: "Рука робота", pl_machine: "Станок",
    pl_sensor: "Датчик", pl_controller: "Контроллер", pl_boiler: "Печь", pl_cooler: "Градирня", pl_silo: "Силос", pl_mixer: "Смеситель",
    pl_flow: "Расходомер", pl_warehouse: "Склад" } },
  archimate: { label: "ArchiMate", isRare: true, shapes: {
    am_actor: "Действующее лицо", am_role: "Роль", am_process: "Бизнес-процесс", am_function: "Бизнес-функция", am_service: "Бизнес-сервис",
    am_object: "Бизнес-объект", am_event: "Событие бизнеса", am_product: "Продукт", am_contract: "Договор",
    am_app_component: "Часть приложения", am_app_function: "Функция приложения", am_app_service: "Сервис приложения",
    am_app_interface: "Интерфейс приложения", am_data: "Данные приложения", am_node: "Узел техники", am_device: "Устройство",
    am_software: "Системная программа", am_tech_service: "Сервис техники", am_artifact: "Файл техники", am_network: "Сеть техники",
    am_goal: "Цель", am_driver: "Причина", am_requirement: "Требование", am_principle: "Принцип", am_capability: "Способность",
    am_work: "Пакет работ", am_plateau: "Ступень", am_gap: "Разрыв" } },
  floor: { label: "Планы помещений", isRare: true, shapes: {
    fl_room: "Комната", fl_wall: "Стена", fl_door: "Дверь", fl_door_double: "Двойная дверь", fl_window: "Окно", fl_stairs: "Лестница",
    fl_lift: "Лифт", fl_desk: "Стол с креслом", fl_table_round: "Круглый стол", fl_meeting: "Стол для встреч", fl_chair: "Стул",
    fl_sofa: "Диван", fl_bed: "Кровать", fl_wardrobe: "Шкаф", fl_toilet: "Туалет", fl_sink: "Раковина", fl_bath: "Ванна",
    fl_stove: "Плита", fl_fridge: "Холодильник", fl_plant: "Растение", fl_column: "Колонна здания", fl_socket: "Розетка" } },
};
