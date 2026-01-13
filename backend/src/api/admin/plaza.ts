import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import type { Database } from '../../storage/queries';
import * as schema from '../../storage/schema';
import { getPublicConfigs, getConfigModels } from '../../storage/queries';
import { verifySession, parseSessionCookie, type SessionPayload } from '../../auth/session';
import { AuthenticationError, NotFoundError } from '../../core/errors';

const plaza = new Hono<{ Variables: { user: SessionPayload; db: Database; jwtSecret: string } }>();

// 认证中间件
async function authMiddleware(c: any, next: () => Promise<void>): Promise<Response | void> {
  const jwtSecret = c.get('jwtSecret') as string;

  let token: string | null = null;
  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.slice(7);
  } else {
    token = parseSessionCookie(c.req.header('Cookie'));
  }

  if (!token) {
    throw new AuthenticationError();
  }

  const session = await verifySession({ secret: jwtSecret }, token);
  if (!session) {
    throw new AuthenticationError('Invalid or expired session');
  }

  c.set('user', session);
  await next();
}

plaza.use('/*', authMiddleware);

// ============================================================================
// 配置广场
// ============================================================================

/**
 * 获取公开配置列表
 */
plaza.get('/configs', async (c) => {
  const db = c.get('db');

  const configs = await getPublicConfigs(db);

  // 获取每个配置的模型数量
  const configsWithStats = await Promise.all(
    configs.map(async (config) => {
      const models = await getConfigModels(db, config.id);
      return {
        id: config.id,
        name: config.name,
        description: config.description,
        inputProtocol: config.inputProtocol,
        outputProtocol: config.outputProtocol,
        ownerName: config.ownerName,
        modelCount: models.length,
        createdAt: config.createdAt,
      };
    })
  );

  return c.json(configsWithStats);
});

/**
 * 获取公开配置详情
 */
plaza.get('/configs/:id', async (c) => {
  const db = c.get('db');
  const configId = parseInt(c.req.param('id'));

  const configs = await db
    .select({
      config: schema.configs,
      ownerName: schema.users.name,
    })
    .from(schema.configs)
    .innerJoin(schema.users, eq(schema.configs.ownerId, schema.users.id))
    .where(eq(schema.configs.id, configId))
    .limit(1);

  if (configs.length === 0 || !configs[0].config.isPublic) {
    throw new NotFoundError('Config not found');
  }

  const config = configs[0];
  const models = await getConfigModels(db, configId);

  return c.json({
    id: config.config.id,
    name: config.config.name,
    description: config.config.description,
    requestProcessors: config.config.requestProcessors
      ? JSON.parse(config.config.requestProcessors)
      : [],
    responseProcessors: config.config.responseProcessors
      ? JSON.parse(config.config.responseProcessors)
      : [],
    ownerName: config.ownerName,
    models: models.map((m) => ({
      name: m.name,
      displayName: m.displayName,
      inputProtocol: m.inputProtocol,
      outputProtocol: m.outputProtocol,
      maxTokens: m.maxTokens,
      reasoningEffort: m.reasoningEffort,
      reasoningBudget: m.reasoningBudget,
      // 不包含渠道映射
    })),
  });
});

/**
 * 导入公开配置
 */
plaza.post('/configs/:id/import', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const configId = parseInt(c.req.param('id'));

  // 获取源配置
  const sourceConfigs = await db
    .select()
    .from(schema.configs)
    .where(eq(schema.configs.id, configId))
    .limit(1);

  if (sourceConfigs.length === 0 || !sourceConfigs[0].isPublic) {
    throw new NotFoundError('Config not found');
  }

  const sourceConfig = sourceConfigs[0];

  // 创建新配置
  const [newConfig] = await db
    .insert(schema.configs)
    .values({
      ownerId: user.userId,
      name: `${sourceConfig.name} (导入)`,
      description: sourceConfig.description,
      isPublic: false,
      requestProcessors: sourceConfig.requestProcessors,
      responseProcessors: sourceConfig.responseProcessors,
    })
    .returning();

  // 复制模型定义（不包含渠道映射）
  const sourceModels = await getConfigModels(db, configId);

  for (const model of sourceModels) {
    await db.insert(schema.configModels).values({
      configId: newConfig.id,
      name: model.name,
      displayName: model.displayName,
      inputProtocol: model.inputProtocol,
      outputProtocol: model.outputProtocol,
      maxTokens: model.maxTokens,
      reasoningEffort: model.reasoningEffort,
      reasoningBudget: model.reasoningBudget,
      requestProcessors: model.requestProcessors,
      responseProcessors: model.responseProcessors,
    });
  }

  return c.json({
    id: newConfig.id,
    name: newConfig.name,
    message: '配置导入成功，请绑定渠道后使用',
  }, 201);
});

export { plaza };
