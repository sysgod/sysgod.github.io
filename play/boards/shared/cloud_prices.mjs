// A rough monthly price of a cloud drawn on the board. The numbers are ordinary list prices of the providers for a small part working the
// whole month in a cheap region, kept here by hand: no price is asked from the internet. A person sets the own price where it matters.
import { SHAPE_LABEL } from "./objects.mjs";

export const PRICES_OF = "2026-10";
const HOURS = 730;
const hourly = price => Math.round(price * HOURS * 100) / 100;

// [dollars a month for one piece, what that piece is]
export const CLOUD_PRICES = {
  aws_ec2: [hourly(0.0416), "t3.medium, 2 vCPU, 4 ГБ"], aws_lambda: [2.3, "1 млн вызовов по 200 мс, 512 МБ"],
    aws_ecs: [0, "сам сервис бесплатный, платят за Fargate или EC2"],
  aws_eks: [hourly(0.1), "один кластер"], aws_fargate: [hourly(0.04937), "1 vCPU, 2 ГБ"], aws_ecr: [1, "10 ГБ образов"],
    aws_lightsail: [12, "2 ГБ"],
  aws_s3: [2.3, "100 ГБ"], aws_ebs: [8, "100 ГБ gp3"], aws_efs: [30, "100 ГБ"], aws_glacier: [0.4, "100 ГБ"], aws_backup: [5, "100 ГБ"],
  aws_rds: [hourly(0.068) + 2.3, "db.t4g.medium, 20 ГБ"], aws_aurora: [hourly(0.073) + 2, "db.t4g.medium, 20 ГБ"],
    aws_dynamodb: [5, "10 ГБ, 2 млн записей"],
  aws_elasticache: [hourly(0.034), "cache.t4g.small"], aws_redshift: [hourly(0.25), "dc2.large"], aws_vpc: [0, "бесплатно"],
    aws_subnet: [0, "бесплатно"],
  aws_elb: [hourly(0.0225) + 5.8, "один балансировщик, 1 LCU"], aws_cloudfront: [8.5, "100 ГБ трафика"],
    aws_route53: [0.9, "одна зона, 1 млн запросов"],
  aws_api_gateway: [3.5, "1 млн запросов"], aws_nat: [hourly(0.045) + 4.5, "один шлюз, 100 ГБ"], aws_igw: [0, "бесплатно"],
    aws_vpn: [hourly(0.05), "одно соединение"],
  aws_sqs: [0.4, "1 млн запросов"], aws_sns: [0.5, "1 млн сообщений"], aws_eventbridge: [1, "1 млн событий"],
    aws_step_functions: [25, "1 млн переходов"],
  aws_mq: [hourly(0.0386), "mq.t3.micro"], aws_ses: [1, "10 000 писем"], aws_iam: [0, "бесплатно"],
    aws_cognito: [0, "до 10 000 человек бесплатно"], aws_kms: [1, "один ключ"],
  aws_secrets: [0.4, "один секрет"], aws_waf: [6, "один список, одно правило"], aws_guardduty: [4, "малый счёт"],
    aws_cloudwatch: [3, "5 ГБ записей, 1 экран"],
  aws_cloudtrail: [0, "первый след бесплатно"], aws_cloudformation: [0, "бесплатно"], aws_kinesis: [hourly(0.015), "один поток"],
    aws_athena: [5, "1 ТБ прочитано"],
  aws_glue: [13.2, "30 часов DPU"], aws_opensearch: [hourly(0.036) + 1.35, "t3.small.search, 10 ГБ"], aws_quicksight: [24, "один автор"],
  aws_sagemaker: [hourly(0.05), "ml.t3.medium"], aws_codebuild: [5, "1000 минут"], aws_codepipeline: [1, "одна цепочка"],
  azure_vm: [hourly(0.0416), "B2s, 2 vCPU, 4 ГБ"], azure_functions: [0.2, "1 млн вызовов сверх бесплатных"], azure_app_service: [13.14,
    "B1"], azure_aks: [0, "сам кластер бесплатный"],
  azure_blob: [1.8, "100 ГБ"], azure_disks: [9.6, "E10, 128 ГБ"], azure_sql: [14.7, "S0"], azure_cosmos: [24, "400 RU"],
    azure_redis: [16, "C0"],
  azure_load_balancer: [18.25, "Standard"], azure_app_gateway: [hourly(0.246), "Standard v2"],
  gcp_compute: [hourly(0.0335), "e2-medium"], gcp_gke: [hourly(0.1), "один кластер"], gcp_functions: [0.4, "1 млн вызовов"],
    gcp_run: [2, "малая нагрузка"],
  gcp_storage: [2, "100 ГБ"], gcp_sql: [hourly(0.0675), "db-g1-small и диск"], gcp_pubsub: [0.4, "10 ГБ"],
    gcp_bigquery: [5, "1 ТБ прочитано"],
};
const CLOUD = /^(?:aws|azure|gcp|k8s|edge)_/;

export const isCloudPart = object => object.type === "shape" && CLOUD.test(object.shape || "");
export const showMoney = value => `$${value.toLocaleString("ru-RU", {
  minimumFractionDigits: value < 100 && value % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

// -> { rows: [{ id, name, shape, units, price, sum, about, isOwn, isKnown }], total, unknown, date }
export function cloudCost(objects) {
  const rows = [...objects].filter(isCloudPart).map(object => {
    const [usual, about] = CLOUD_PRICES[object.shape] || [];
    const isOwn = Number.isFinite(object.monthlyPrice);
    const price = isOwn ? object.monthlyPrice : usual;
    const units = object.units ?? 1;
    return { id: object.id, name: (object.text || SHAPE_LABEL[object.shape] || "").replace(/\n/g, " "), shape: SHAPE_LABEL[object.shape]
      || object.shape, units,
      price: price ?? null, sum: price === undefined ? null : Math.round(price * units * 100) / 100, about: about
        || "цены нет, поставьте свою", isOwn, isKnown: price !== undefined };
  }).sort((first, second) => (second.sum ?? -1) - (first.sum ?? -1) || first.name.localeCompare(second.name, "ru"));
  return { rows, total: Math.round(rows.reduce((sum, row) => sum + (row.sum || 0), 0) * 100) / 100,
    unknown: rows.filter(row => !row.isKnown).length, date: PRICES_OF };
}
