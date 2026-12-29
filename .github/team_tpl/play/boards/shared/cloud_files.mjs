// A picture of a cloud out of its description: Terraform (.tf, its state or plan as JSON), CloudFormation (JSON or YAML) or a plain JSON
// list
// of parts and links. The text is only read: nothing is started, no provider and no address is asked.
import { shapeNamed } from "./shape_names.mjs";
import { GraphModel } from "./graph_model.mjs";
import { readYaml } from "./yaml_words.mjs";

// The type in the description -> our shape. What is not here is looked up by the name of the service.
const TERRAFORM = { aws_instance: "aws_ec2", aws_launch_template: "aws_ec2", aws_lambda_function: "aws_lambda", aws_s3_bucket: "aws_s3",
  aws_db_instance: "aws_rds",
  aws_rds_cluster: "aws_aurora", aws_dynamodb_table: "aws_dynamodb", aws_elasticache_cluster: "aws_elasticache",
    aws_elasticache_replication_group: "aws_elasticache",
  aws_lb: "aws_elb", aws_alb: "aws_elb", aws_elb: "aws_elb", aws_cloudfront_distribution: "aws_cloudfront", aws_route53_zone: "aws_route53",
  aws_api_gateway_rest_api: "aws_api_gateway", aws_apigatewayv2_api: "aws_api_gateway", aws_sqs_queue: "aws_sqs", aws_sns_topic: "aws_sns",
    aws_ecs_service: "aws_ecs",
  aws_ecs_cluster: "aws_ecs", aws_eks_cluster: "aws_eks", aws_ecr_repository: "aws_ecr", aws_nat_gateway: "aws_nat",
    aws_internet_gateway: "aws_igw",
  aws_autoscaling_group: "aws_autoscaling", aws_iam_role: "aws_iam", aws_kms_key: "aws_kms", aws_secretsmanager_secret: "aws_secrets",
    aws_wafv2_web_acl: "aws_waf",
  aws_cognito_user_pool: "aws_cognito", aws_cloudwatch_log_group: "aws_cloudwatch", aws_kinesis_stream: "aws_kinesis",
    aws_efs_file_system: "aws_efs",
  aws_ebs_volume: "aws_ebs", aws_redshift_cluster: "aws_redshift", aws_sfn_state_machine: "aws_step_functions",
    aws_cloudwatch_event_rule: "aws_eventbridge",
  azurerm_linux_virtual_machine: "azure_vm", azurerm_windows_virtual_machine: "azure_vm", azurerm_virtual_machine: "azure_vm",
    azurerm_kubernetes_cluster: "azure_aks",
  azurerm_storage_account: "azure_blob", azurerm_mssql_database: "azure_sql", azurerm_cosmosdb_account: "azure_cosmos",
    azurerm_lb: "azure_load_balancer",
  azurerm_linux_function_app: "azure_functions", azurerm_linux_web_app: "azure_app_service", azurerm_redis_cache: "azure_redis",
  google_compute_instance: "gcp_compute", google_container_cluster: "gcp_gke", google_storage_bucket: "gcp_storage",
    google_sql_database_instance: "gcp_sql",
  google_cloudfunctions_function: "gcp_functions", google_cloud_run_service: "gcp_run", google_pubsub_topic: "gcp_pubsub",
    google_bigquery_dataset: "gcp_bigquery" };
const FORMATION = { "EC2::Instance": "aws_ec2", "Lambda::Function": "aws_lambda", "Serverless::Function": "aws_lambda",
  "S3::Bucket": "aws_s3", "RDS::DBInstance": "aws_rds",
  "RDS::DBCluster": "aws_aurora", "DynamoDB::Table": "aws_dynamodb", "ElasticLoadBalancingV2::LoadBalancer": "aws_elb",
    "ElasticLoadBalancing::LoadBalancer": "aws_elb",
  "CloudFront::Distribution": "aws_cloudfront", "ApiGateway::RestApi": "aws_api_gateway", "ApiGatewayV2::Api": "aws_api_gateway",
    "SQS::Queue": "aws_sqs",
  "SNS::Topic": "aws_sns", "ECS::Service": "aws_ecs", "ECS::Cluster": "aws_ecs", "EKS::Cluster": "aws_eks", "IAM::Role": "aws_iam",
    "EC2::NatGateway": "aws_nat",
  "EC2::InternetGateway": "aws_igw", "ElastiCache::CacheCluster": "aws_elasticache", "Kinesis::Stream": "aws_kinesis",
    "Logs::LogGroup": "aws_cloudwatch",
  "AutoScaling::AutoScalingGroup": "aws_autoscaling", "Cognito::UserPool": "aws_cognito", "KMS::Key": "aws_kms",
    "SecretsManager::Secret": "aws_secrets",
  "Events::Rule": "aws_eventbridge", "StepFunctions::StateMachine": "aws_step_functions", "EC2::Volume": "aws_ebs",
    "EFS::FileSystem": "aws_efs" };
// Parts that hold others, from the outside in.
const HOLDERS = ["azurerm_resource_group", "aws_vpc", "azurerm_virtual_network", "google_compute_network", "aws_subnet", "azurerm_subnet",
  "google_compute_subnetwork",
  "EC2::VPC", "EC2::Subnet"];
// Parts of the plumbing: they only join others, so they would hide the picture. Their links lead on to what they join.
const PLUMBING = /(?:_association|_attachment|_policy|_policy_document|_rule|_route|_route_table|_permission|_listener|_target_group|_version|_object|_acl|_block|_gateway_(?:method|resource|integration|deployment|stage)|RouteTable|Route|Association|Attachment|Policy|Permission|Listener|TargetGroup|SecurityGroup|_security_group|_subnet_group|SubnetGroup|InstanceProfile|_instance_profile|_record|_network_interface)$/;
const PROVIDER = { aws: "aws", azurerm: "azure", google: "gcp", kubernetes: "k8s" };
const FACTS = ["instance_type", "InstanceType", "instance_class", "DBInstanceClass", "size", "machine_type", "engine", "Engine", "runtime",
  "Runtime", "cidr_block", "CidrBlock",
  "region", "availability_zone", "memory_size", "MemorySize", "allocated_storage", "AllocatedStorage", "desired_count", "DesiredCount"];

// ---------------------------------------------------------------- Terraform

// Words in quotes and remarks must not open or close a brace. Every letter keeps its place.
function hushed(text) {
  return text.replace(/<<-?\s*"?(\w+)"?[^\n]*\n[\s\S]*?\n\s*\1\b|"(?:[^"\\\n]|\\.)*"|#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, found =>
    (found[0] === "\"" || found[0] === "<" ? found.replace(/[{}]/g, " ") : found.replace(/[^\n]/g, " ")));
}

function closing(text, from) {
  let depth = 1;
  for (let at = from; at < text.length; at++) {
    depth += text[at] === "{" ? 1 : text[at] === "}" ? -1 : 0;
    if (!depth) {
      return at;
    }
  }
  return text.length;
}

function terraformParts(given) {
  const text = hushed(given);
  const parts = [];
  for (const match of text.matchAll(/^[ \t]*(resource|data|module)\s+"([^"]+)"(?:\s+"([^"]+)")?\s*\{/gm)) {
    const [, word, first, second] = match;
    const from = match.index + match[0].length;
    const to = closing(text, from);
    const body = text.slice(from, to);
    const [type, name] = word === "module" ? ["module", first] : [first, second || ""];
    if (word === "data") {
      continue;
    }
    const value = field => body.match(new RegExp(`^\\s*${field}\\s*=\\s*"?([^"\\n]*)"?`, "m"))?.[1].trim();
    const tags = body.match(/\btags\s*=\s*(?:merge\([^{]*)?\{([^}]*)\}/)?.[1] || "";
    parts.push({ key: word === "module" ? `module.${name}` : `${type}.${name}`, type, name, line: text.slice(0, match.index).split("\n")
      .length - 1,
      end: text.slice(0, to).split("\n").length - 1, count: Number(value("count")) || 1,
        facts: Object.fromEntries([...FACTS.map(field => [field, value(field)]),
        ...[...tags.matchAll(/"?([\w:.-]+)"?\s*[=:]\s*"([^"]*)"/g)].map(([, tag, said]) => [tag, said])].filter(([, said]) => said)),
      references: [...body.matchAll(/\b(module\.[\w-]+|(?:aws|azurerm|google|kubernetes|cloudflare|vsphere|random|tls)_\w+\.[\w-]+)/g)].map(([, name]) => name) });
  }
  return parts;
}

function stateParts(document) {
  const parts = [];
  const add = (entry, prefix) => {
    const values = entry.values || entry.instances?.[0]?.attributes || {};
    const tags = values.tags && typeof values.tags === "object" ? values.tags : {};
    parts.push({ key: `${prefix}${entry.type}.${entry.name}`, type: String(entry.type), name: String(entry.name), line: 0,
      count: entry.instances?.length || 1, id: values.id,
      facts: { ...Object.fromEntries(FACTS.filter(field => ["string", "number"].includes(typeof values[field]))
        .map(field => [field, String(values[field])])),
        ...Object.fromEntries(Object.entries(tags).map(([tag, said]) => [tag, String(said)])) },
      references: [...(entry.depends_on || []), ...(entry.instances?.[0]?.dependencies || [])].map(String), values });
  };
  const visit = (module, prefix, depth) => {
    (module.resources || []).filter(entry => entry.mode !== "data").forEach(entry => add(entry, prefix));
    depth < 10 && (module.child_modules || []).forEach(child => visit(child, prefix, depth + 1));
  };
  const root = document.planned_values?.root_module || document.values?.root_module;
  visit(root || document, "", 0);
  // The state knows its parts by their numbers: "vpc-1" in one part is the id of another.
  const byId = new Map(parts.filter(part => part.id).map(part => [String(part.id), part.key]));
  parts.forEach(part => {
    const texts = JSON.stringify(part.values).match(/"[^"]{3,200}"/g) || [];
    texts.map(text => byId.get(text.slice(1, -1))).filter(key => key && key !== part.key).forEach(key => part.references.push(key));
    delete part.values;
  });
  return parts;
}

// ---------------------------------------------------------------- CloudFormation and plain lists

function formationParts(document) {
  const resources = document.Resources;
  return Object.entries(resources).filter(([, part]) => part && typeof part === "object").map(([name, part]) => {
    const given = part.Properties && typeof part.Properties === "object" ? part.Properties : {};
    const references = [part.DependsOn].flat().filter(Boolean).map(String);
    const look = (value, depth) => {
      if (depth > 30 || value === null) {
        return;
      }
      if (typeof value === "string") {
        for (const [, wanted] of value.matchAll(/\$\{([\w]+)(?:\.[\w.]+)?\}/g)) {
          Object.hasOwn(resources, wanted) && references.push(wanted);
        }
      } else if (Array.isArray(value)) {
        value.forEach(child => look(child, depth + 1));
      } else if (typeof value === "object") {
        const wanted = value.Ref || [value["Fn::GetAtt"]].flat()[0];
        typeof wanted === "string" && references.push(wanted.split(".")[0]);
        Object.values(value).forEach(child => look(child, depth + 1));
      }
    };
    look(given, 0);
    const tags = Array.isArray(given.Tags) ? given.Tags : [];
    return { key: name, type: String(part.Type || "").replace(/^AWS::/, ""), name, line: 0, count: 1, references,
      facts: Object.fromEntries([...FACTS.map(field =>
      [field, ["string", "number"].includes(typeof given[field]) ? String(given[field]) : ""]),
        ...tags.map(tag => [String(tag?.Key), typeof tag?.Value === "string" ? tag.Value
      : ""])].filter(([tag, said]) => tag && said)) };
  });
}

function plainParts(document, model) {
  const nodes = [document.nodes, document.resources, document.items].find(Array.isArray) || [];
  const links = [document.edges, document.links, document.connections].find(Array.isArray) || [];
  const word = (entry, ...names) => names.map(name => entry[name]).find(value => ["string", "number"].includes(typeof value));
  const nameOf = (entry, index) => String(word(entry, "id", "key", "name") ?? index + 1);
  const parents = new Set(nodes.map(entry => String(word(entry, "parent", "group") ?? "")).filter(Boolean));
  nodes.forEach((entry, index) => {
    const key = nameOf(entry, index);
    const parent = String(word(entry, "parent", "group") ?? "");
    const text = String(word(entry, "label", "name", "title") ?? key);
    if (parents.has(key)) {
      model.group(key, { text, parent });
      return;
    }
    const type = String(word(entry, "type", "kind", "service") ?? "");
    model.node(key, { text, shape: shapeFor(type) || "rounded", group: parent,
      facts: Object.fromEntries(Object.entries(entry.tags && typeof entry.tags === "object" ? entry.tags
      : {}).map(([tag, value]) => [tag, String(value)])), units: Number(entry.count) || 1 });
  });
  parents.forEach(key => model.groups.has(key) || model.group(key, { text: key }));
  links.forEach(link => {
    const [from, to] = [word(link, "from", "source", "start"), word(link, "to", "target", "end")].map(value => String(value ?? ""));
    if ([from, to].every(key => model.nodes.has(key) || model.groups.has(key))) {
      model.edge(from, to, { label: String(word(link, "label", "name") ?? "") });
    } else {
      model.problem(0, `Связь «${from} → ${to}» ведёт к части, которой нет`);
    }
  });
}

function shapeFor(type) {
  if (TERRAFORM[type] || FORMATION[type]) {
    return TERRAFORM[type] || FORMATION[type];
  }
  const [prefix] = type.split("_");
  const kit = PROVIDER[prefix] || (type.includes("::") ? "aws" : "");
  const bare = type.includes("::") ? type.split("::") : [type.slice(prefix.length + 1), type.slice(prefix.length + 1).replace(/_\w+$/, "")];
  return (kit ? bare.map(name => shapeNamed(name, kit)).find(Boolean) : ["aws", "azure", "gcp", "k8s"].map(name => shapeNamed(type, name))
    .find(Boolean)
    || shapeNamed(type)) || "";
}

// ---------------------------------------------------------------- parts -> scheme

function drawParts(parts, model) {
  const byKey = new Map(parts.map(part => [part.key, part]));
  const targetsOf = part => [...new Set(part.references)].filter(key => key !== part.key && byKey.has(key));
  const rank = part => HOLDERS.indexOf(part.type);
  // What a part of the plumbing joins is joined directly.
  const onwards = (key, seen) => (seen.has(key) ? [] : PLUMBING.test(byKey.get(key).type) ? targetsOf(byKey.get(key))
    .flatMap(next => onwards(next, new Set([...seen, key])))
    : [key]);
  const holderOf = part => {
    const holders = targetsOf(part).flatMap(key => onwards(key, new Set())).map(key => byKey.get(key)).filter(entry => rank(entry) >= 0
      && (rank(part) < 0 || rank(entry) < rank(part)));
    return holders.sort((first, second) => rank(second) - rank(first))[0]?.key || "";
  };
  const drawn = parts.filter(part => !PLUMBING.test(part.type));
  const used = new Set(drawn.map(holderOf).filter(Boolean));
  for (const part of drawn) {
    const group = holderOf(part);
    const title = part.facts.Name || part.name;
    if (rank(part) >= 0 && used.has(part.key)) {
      model.group(part.key, { text: `${title}`
        + `${part.facts.cidr_block || part.facts.CidrBlock ? ` · ${part.facts.cidr_block || part.facts.CidrBlock}` : ""}`, parent: group,
        end: part.end ?? part.line }, part.line);
    } else {
      model.node(part.key, { text: title, shape: shapeFor(part.type) || "rounded", group, end: part.end ?? part.line,
        facts: { тип: part.type, ...part.facts },
        units: part.count }, part.line);
    }
  }
  const said = new Set();
  const join = (from, to, line) => {
    const pair = `${from}>${to}`;
    const isInside = key => {
      for (let at = model.nodes.get(key)?.group || model.groups.get(key)?.parent; at; at = model.groups.get(at)?.parent) {
        if (at === to) {
          return true;
        }
      }
      return false;
    };
    if (from !== to && !said.has(pair) && !isInside(from) && !model.groups.has(to)) {
      said.add(pair);
      model.edge(from, to, {}, line);
    }
  };
  for (const part of parts) {
    const targets = targetsOf(part).flatMap(key => onwards(key, new Set([part.key])));
    if (!PLUMBING.test(part.type)) {
      targets.forEach(key => join(part.key, key, part.line));
    } else if (targets.length === 2 && !targets.some(key => model.groups.has(key))) {
      join(targets[0], targets[1], part.line);
    }
  }
}

function documentOf(text) {
  const trimmed = String(text).trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch (error) {
      throw new Error(`JSON не читается: ${error.message.slice(0, 120)}`);
    }
  }
  return readYaml(trimmed);
}

const isTerraform = text => /^[ \t]*(?:resource\s+"[^"]+"\s+"[^"]+"|module\s+"[^"]+")\s*\{/m.test(text);
const isFormation = text => /^\s*"?Resources"?\s*:/m.test(text) && /"?Type"?\s*:\s*["']?(?:AWS|Alexa)::/.test(text);
const isPlain = text => /^\s*[{[]/.test(text) && (/"(?:planned_values|root_module|terraform_version)"\s*:/.test(text)
  || (/"(?:nodes|resources|items)"\s*:\s*\[/.test(text)
  && /"(?:edges|links|connections)"\s*:|"instances"\s*:/.test(text)));

export const isCloud = text => isTerraform(text) || isFormation(text) || isPlain(text);

export function parseCloud(given) {
  const text = String(given);
  const model = new GraphModel("cloud", "cloud");
  model.way = "right";
  if (isTerraform(text)) {
    drawParts(terraformParts(text), model);
  } else {
    const document = documentOf(text);
    if (document?.Resources && typeof document.Resources === "object") {
      drawParts(formationParts(document), model);
    } else if (document && (document.planned_values || document.values || (Array.isArray(document.resources)
        && document.resources.some(entry => entry?.instances)))) {
      drawParts(stateParts(document), model);
    } else if (document && typeof document === "object") {
      plainParts(document, model);
    }
  }
  if (!model.nodes.size && !model.groups.size) {
    throw new Error("В описании нет ни одной части облака: читаю Terraform, CloudFormation и JSON со списками nodes и edges");
  }
  return model.settle();
}
