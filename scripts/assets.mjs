import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';

const awsUrl = 'https://d1.awsstatic.com/onedam/marketing-channels/website/public/shared/architecture-icon-release/Icon-package_07312026.5846e92413caa21490223536cc97f1269e44fa92.zip';
const awsDigest = 'd2d166c453526471749d520e0db022c459abef759d2946cf2dd1d1c992dc6526';
const fontUrl = 'https://raw.githubusercontent.com/excalidraw/excalidraw/v0.18.0/packages/excalidraw/fonts/Excalifont/';
const root = new URL('../public/generated/', import.meta.url);
const featured = {
  'aws-lambda': 'Lambda', 'amazon-ec2': 'EC2', 'amazon-simple-storage-service': 'S3',
  'amazon-rds': 'RDS', 'amazon-simple-queue-service': 'SQS', 'amazon-dynamodb': 'DynamoDB',
  'amazon-api-gateway': 'API Gateway', 'amazon-cloudfront': 'CloudFront', 'amazon-elastic-container-service': 'ECS',
  'amazon-elastic-kubernetes-service': 'EKS', 'amazon-eventbridge': 'EventBridge', 'amazon-route-53': 'Route 53',
};

async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Could not download ${url} (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

const asset = file => new URL(file, root);
const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const words = text => text.replace(/[-_]+/g, ' ');

async function buildIcons(zip) {
  if (createHash('sha256').update(zip).digest('hex') !== awsDigest) throw new Error('AWS icon package checksum mismatch.');
  const service = /^Architecture-Service-Icons_[^/]+\/Arch_([^/]+)\/64\/Arch_(.+)_64\.svg$/;
  const resource = /^Resource-Icons_[^/]+\/Res_([^/]+)\/Res_(.+)_48\.svg$/;
  const boundaryFiles = {
    Region: 'region', 'Virtual-private-cloud-VPC': 'vpc',
    'Private-subnet': 'subnet',
  };
  const group = /^Architecture-Group-Icons_[^/]+\/([^/]+)_32\.svg$/;
  const files = unzipSync(zip, { filter: ({ name }) => service.test(name) || resource.test(name) || group.test(name) });
  const icons = new Map();
  await mkdir(asset('aws/'), { recursive: true });
  for (const [name, bytes] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    const groupName = name.match(group)?.[1];
    if (groupName) {
      if (boundaryFiles[groupName]) await writeFile(asset(`aws/group-${boundaryFiles[groupName]}.svg`), bytes);
      continue;
    }
    const match = name.match(service) ?? name.match(resource);
    const type = service.test(name) ? 'service' : 'resource';
    const [, category, rawName] = match;
    const key = slug(rawName);
    const baseId = `${type}-${key}`;
    const id = icons.has(baseId) ? `${baseId}-${slug(category)}` : baseId;
    const alias = type === 'service' ? featured[key] : undefined;
    const title = words(rawName);
    const src = `/generated/aws/${id}.svg`;
    await writeFile(asset(`aws/${id}.svg`), bytes);
    icons.set(id, { id, title, alias, category: words(category), src, featured: Boolean(alias) });
  }
  if (icons.size < 100 || !icons.has('service-aws-lambda')) throw new Error('AWS catalog is incomplete.');
  await writeFile(asset('aws-catalog.json'), JSON.stringify([...icons.values()]));
  console.log(`Prepared ${icons.size} official AWS icons.`);
}

async function buildFont() {
  const definition = (await download(`${fontUrl}index.ts`)).toString('utf8');
  const files = new Map([...definition.matchAll(/import (_\d+) from "\.\/(Excalifont-[a-f\d-\w]+\.woff2)"/g)].map(([, id, file]) => [id, file]));
  const ranges = [...definition.matchAll(/uri: (_\d+),\s*descriptors: \{\s*unicodeRange:\s*"([^"]+)"/g)];
  if (files.size !== 7 || ranges.length !== files.size) throw new Error('Unexpected Excalifont font metadata.');
  await mkdir(asset('fonts/'), { recursive: true });
  await Promise.all([...files.values()].map(async file => writeFile(asset(`fonts/${file}`), await download(`${fontUrl}${file}`))));
  const css = ranges.map(([, id, range]) => `@font-face { font-family: Excalifont; font-weight: 400; font-style: normal; font-display: swap; src: url('./${files.get(id)}') format('woff2'); unicode-range: ${range}; }`);
  await writeFile(asset('fonts/excalifont.css'), css.join('\n'));
  const license = definition.match(/(copyright: Copyright[\s\S]*?)\*\//)?.[1];
  if (!license) throw new Error('Excalifont license text is missing.');
  await writeFile(asset('fonts/Excalifont-LICENSE.txt'), license);
  await copyFile(new URL('../node_modules/@fontsource-variable/inter/LICENSE', import.meta.url), asset('fonts/Inter-LICENSE.txt'));
}

const zip = process.env.AWS_ICON_ARCHIVE ? readFile(process.env.AWS_ICON_ARCHIVE) : download(awsUrl);
await Promise.all([zip.then(buildIcons), buildFont()]);
