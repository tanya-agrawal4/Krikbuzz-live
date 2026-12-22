import { PrismaClient, UserRole } from '@prisma/client';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { loadDotEnv } from '../src/config/env.js';
import { DEMO_MATCH, DEMO_MATCH_ID, DEMO_PLAYERS } from '../src/cricket/demoMatch.js';

const seedEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .trim()
    .refine(
      (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
      'DATABASE_URL must be a valid PostgreSQL connection string',
    ),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  SEED_DEMO_ADMIN_EMAIL: z.string().trim().toLowerCase().email().default('admin@krikbuzz.local'),
  SEED_DEMO_ADMIN_PASSWORD: z
    .string()
    .min(8, 'SEED_DEMO_ADMIN_PASSWORD must be at least 8 characters')
    .max(72),
  SEED_DEMO_ADMIN_NAME: z.string().trim().min(2).max(80).default('Demo Admin'),
  SEED_DEMO_FAN_EMAIL: z.string().trim().toLowerCase().email().default('fan@krikbuzz.local'),
  SEED_DEMO_FAN_PASSWORD: z
    .string()
    .min(8, 'SEED_DEMO_FAN_PASSWORD must be at least 8 characters')
    .max(72),
  SEED_DEMO_FAN_NAME: z.string().trim().min(2).max(80).default('Demo Fan'),
});

async function seedUser(
  prisma: PrismaClient,
  input: {
    email: string;
    password: string;
    name: string;
    role: UserRole;
    bcryptRounds: number;
  },
): Promise<'created' | 'existing'> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    // Do not overwrite existing accounts or passwords on re-seed.
    return 'existing';
  }

  const passwordHash = await bcrypt.hash(input.password, input.bcryptRounds);
  await prisma.user.create({
    data: {
      email: input.email,
      passwordHash,
      name: input.name,
      role: input.role,
    },
  });

  return 'created';
}

async function seedDemoMatch(prisma: PrismaClient): Promise<void> {
  await prisma.match.upsert({
    where: { id: DEMO_MATCH_ID },
    update: {
      title: DEMO_MATCH.title,
      teamA: DEMO_MATCH.teamA,
      teamB: DEMO_MATCH.teamB,
      teamAShort: DEMO_MATCH.teamAShort,
      teamBShort: DEMO_MATCH.teamBShort,
      venue: DEMO_MATCH.venue,
    },
    create: {
      ...DEMO_MATCH,
      status: 'LIVE',
      currentCycleNumber: 1,
      lastSequence: 0,
    },
  });

  for (const player of DEMO_PLAYERS) {
    await prisma.player.upsert({
      where: {
        matchId_teamSide_battingOrder: {
          matchId: DEMO_MATCH_ID,
          teamSide: player.teamSide,
          battingOrder: player.battingOrder,
        },
      },
      update: {},
      create: {
        matchId: DEMO_MATCH_ID,
        ...player,
      },
    });
  }

  await prisma.matchCycle.upsert({
    where: {
      matchId_cycleNumber: {
        matchId: DEMO_MATCH_ID,
        cycleNumber: 1,
      },
    },
    update: {},
    create: {
      matchId: DEMO_MATCH_ID,
      cycleNumber: 1,
      status: 'IN_PROGRESS',
    },
  });
}

async function main(): Promise<void> {
  loadDotEnv();

  const parsed = seedEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid seed environment configuration:\n${details}`);
  }

  const config = parsed.data;
  if (config.SEED_DEMO_ADMIN_EMAIL === config.SEED_DEMO_FAN_EMAIL) {
    throw new Error('SEED_DEMO_ADMIN_EMAIL and SEED_DEMO_FAN_EMAIL must be different.');
  }

  const prisma = new PrismaClient();
  try {
    const adminResult = await seedUser(prisma, {
      email: config.SEED_DEMO_ADMIN_EMAIL,
      password: config.SEED_DEMO_ADMIN_PASSWORD,
      name: config.SEED_DEMO_ADMIN_NAME,
      role: UserRole.ADMIN,
      bcryptRounds: config.BCRYPT_ROUNDS,
    });

    const fanResult = await seedUser(prisma, {
      email: config.SEED_DEMO_FAN_EMAIL,
      password: config.SEED_DEMO_FAN_PASSWORD,
      name: config.SEED_DEMO_FAN_NAME,
      role: UserRole.FAN,
      bcryptRounds: config.BCRYPT_ROUNDS,
    });

    await seedDemoMatch(prisma);

    console.log(
      `Seed complete: admin=${adminResult}, fan=${fanResult}, demoMatch=ready (${DEMO_PLAYERS.length} players)`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
