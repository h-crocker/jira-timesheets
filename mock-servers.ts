// CommonJS, like the mocks themselves, so ts-node runs it without a build step.
const jira = require('./mock-jira-server') as typeof import('./mock-jira-server');
const github = require('./mock-github-server') as typeof import('./mock-github-server');
const graph = require('./mock-graph-server') as typeof import('./mock-graph-server');

// Starts the mocks: Jira Cloud on PORT (3000), GitHub on GITHUB_PORT (3001) and Microsoft Graph
// on GRAPH_PORT (3002).
async function main(): Promise<void> {
  const [jiraServer, githubServer, graphServer] = await Promise.all([
    jira.startServer(),
    github.startServer(),
    graph.startServer(),
  ]);
  const port = (server: typeof jiraServer) => {
    const address = server.address();
    return typeof address === 'object' && address !== null ? address.port : '?';
  };
  console.log(`Mock Jira server listening on http://localhost:${port(jiraServer)}`);
  console.log(`Mock GitHub server listening on http://localhost:${port(githubServer)}`);
  console.log(`Mock Graph server listening on http://localhost:${port(graphServer)}/v1.0`);
}

void main();
