import { Pool, ClientConfig } from 'pg';
import { AttachmentRepository } from '../../attachments/repository';
import { uploadPipeline } from '../../attachments/pipeline';
import { runDeletionBatch } from '../../attachments/worker';
import { synthetic } from './syntheticImages';
interface Input {
  mode: 'upload' | 'delete';
  stage: string;
  a: { id: string; object_key: string };
  root: string;
  connection: ClientConfig;
  env: NodeJS.ProcessEnv;
  now: string;
}
process.once('message', async (input: Input) => {
  const pool = new Pool(input.connection),
    repo = new AttachmentRepository(
      pool,
      input.env,
      () => new Date(input.now),
      async () => 10737418240n
    );
  const checkpoint = async (stage: string) => {
    if (stage === input.stage) {
      process.send?.({ stage });
      await new Promise<void>(() => {});
    }
  };
  try {
    if (input.mode === 'upload') {
      await uploadPipeline(repo, input.root, input.a, () => synthetic('png'), checkpoint);
    } else {
      await runDeletionBatch(repo, input.root, checkpoint);
    }
    await pool.end();
    process.exit(0);
  } catch {
    await pool.end();
    process.exit(2);
  }
});
