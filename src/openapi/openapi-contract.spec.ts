import { readFileSync } from 'node:fs';

const contract = JSON.parse(
  readFileSync(new URL('../../openapi.json', import.meta.url), 'utf8'),
) as {
  paths: Record<string, unknown>;
  components: { schemas: Record<string, unknown> };
  servers: { url: string }[];
};

describe('openapi.json', () => {
  it('lists paths in alphabetical order, so moving a controller between modules leaves the file unchanged', () => {
    const paths = Object.keys(contract.paths);
    expect(paths).toEqual([...paths].sort());
  });

  it('lists schemas in alphabetical order for the same reason', () => {
    const schemas = Object.keys(contract.components.schemas);
    expect(schemas).toEqual([...schemas].sort());
  });

  it('names the local server on port 3000 (paths already carry /v1)', () => {
    expect(contract.servers).toEqual([{ url: 'http://localhost:3000' }]);
  });
});
