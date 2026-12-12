import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseExternalKnowledgePackage } from '../src/utils/externalKnowledge';

const trial = {
  filename: 'nurnote-knowledge-beta-0.2-preview2.json',
  id: 'nurnote-private-beta-20261211-v02-preview2',
  sequence: 3,
  digest: 'ab9ea268a85b9d55b03b635c113e5fba035b0a6c95c59fe72e56496eabe6691a',
};

export function readTrialPack(file = process.env.NURNOTE_BUNDLED_KNOWLEDGE_PACK ||
  path.join('.private-packs', trial.filename)) {
  const raw = fs.readFileSync(file, 'utf8');
  const result = parseExternalKnowledgePackage(raw);
  if (!result.ok) throw new Error(result.error);
  const { data, computedSha256 } = result;
  const report = {
    package_id: data.package_id, release_sequence: data.release_sequence,
    facts: data.facts.length, cards: data.cards.length,
    candidates: new Set(data.facts.map(f => f.candidate_id)).size,
    package_sha256: computedSha256,
    file_sha256: createHash('sha256').update(raw).digest('hex'),
  };
  if (report.package_id !== trial.id || report.release_sequence !== trial.sequence ||
      report.cards !== 200 || report.facts !== 200 || report.candidates !== 75 ||
      computedSha256 !== trial.digest) throw new Error('Expected verified 200-card preview2 package');
  console.log(JSON.stringify(report));
  return { raw, filename: path.basename(file), report };
}
