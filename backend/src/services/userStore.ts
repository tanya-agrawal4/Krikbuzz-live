import { Prisma, type PrismaClient, type UserRole } from '@prisma/client';

export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
}

export interface UserStore {
  findByEmail(email: string): Promise<StoredUser | null>;
  findById(id: string): Promise<StoredUser | null>;
  create(input: CreateUserInput): Promise<StoredUser>;
}

export function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export function createPrismaUserStore(prisma: PrismaClient): UserStore {
  return {
    findByEmail(email) {
      return prisma.user.findUnique({ where: { email } });
    },
    findById(id) {
      return prisma.user.findUnique({ where: { id } });
    },
    create(input) {
      return prisma.user.create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          name: input.name,
          role: input.role,
        },
      });
    },
  };
}
