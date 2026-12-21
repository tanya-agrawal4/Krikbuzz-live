import { PrismaClient } from '@prisma/client';

declare global {
  var __krikbuzzPrisma: PrismaClient | undefined;
}

export function getPrismaClient(): PrismaClient {
  if (!globalThis.__krikbuzzPrisma) {
    globalThis.__krikbuzzPrisma = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return globalThis.__krikbuzzPrisma;
}

export async function disconnectPrisma(): Promise<void> {
  if (globalThis.__krikbuzzPrisma) {
    await globalThis.__krikbuzzPrisma.$disconnect();
    globalThis.__krikbuzzPrisma = undefined;
  }
}
