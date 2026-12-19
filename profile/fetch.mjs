import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, 'config.json');
const outPath = path.join(__dirname, 'data', 'github.json');

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN set — skipping live GitHub fetch. Cards will render with sample data.');
  process.exit(0);
}

const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
const username = config.username;

const query = `
query($login: String!) {
  user(login: $login) {
    login
    name
    followers { totalCount }
    repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, first: 100, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node { name color }
          }
        }
      }
    }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          firstDay
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
  }
}
`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': `${username}-profile-cards`,
  },
  body: JSON.stringify({ query, variables: { login: username } }),
});

if (!res.ok) {
  const text = await res.text();
  throw new Error(`GitHub GraphQL error ${res.status}: ${text}`);
}

const json = await res.json();
if (json.errors?.length) {
  throw new Error(`GitHub GraphQL returned errors: ${JSON.stringify(json.errors)}`);
}

const user = json.data?.user;
if (!user) {
  throw new Error(`User "${username}" not found.`);
}

const langTotals = new Map();
let totalStars = 0;

for (const repo of user.repositories.nodes || []) {
  totalStars += repo.stargazerCount || 0;
  for (const edge of repo.languages?.edges || []) {
    const name = edge.node?.name;
    if (!name) continue;
    langTotals.set(name, (langTotals.get(name) || 0) + (edge.size || 0));
  }
}

const languages = [...langTotals.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([name, bytes]) => ({ name, bytes }));

const cc = user.contributionsCollection;
const calendar = cc.contributionCalendar;
const levelMap = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

const weeks = (calendar.weeks || []).map((w) => ({
  firstDay: w.firstDay,
  days: (w.contributionDays || []).map((d) => ({
    date: d.date,
    count: d.contributionCount,
    level: levelMap[d.contributionLevel] ?? 0,
  })),
}));

const payload = {
  fetchedAt: new Date().toISOString(),
  isSample: false,
  stats: {
    commits: (cc.totalCommitContributions || 0) + (cc.restrictedContributionsCount || 0),
    prs: user.pullRequests?.totalCount ?? cc.totalPullRequestContributions ?? 0,
    issues: user.issues?.totalCount ?? cc.totalIssueContributions ?? 0,
    stars: totalStars,
    repos: user.repositories?.totalCount || 0,
    followers: user.followers?.totalCount || 0,
  },
  languages,
  calendar: {
    total: calendar.totalContributions || 0,
    weeks,
  },
};

await fs.mkdir(path.dirname(outPath), { recursive: true });
await fs.writeFile(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
console.log(`Saved real GitHub data for ${username} to ${path.relative(process.cwd(), outPath)}`);
