import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { AuditLog } from "../../src/modules/audit/audit.model";
import { User, type IUser } from "../../src/modules/users/user.model";
import { News } from "../../src/modules/news/news.model";
import { PaymentChannel } from "../../src/modules/payment-channels/channel.model";
import { MediaAsset } from "../../src/modules/media/media.model";
import { Campaign } from "../../src/modules/campaigns/campaign.model";
import { Donation } from "../../src/modules/donations/donation.model";
import { registerToken } from "../mocks/identity.mock";
import type { Role } from "../../src/constants/permissions";
import type { VerifiedIdentity } from "../../src/services/identity.service";

let server: MongoMemoryReplSet | undefined;

export async function startDb(): Promise<void> {
  server = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); // transactions need a replica set
  await mongoose.connect(server.getUri());
  await Promise.all([User.init(), AuditLog.init(), News.init(), PaymentChannel.init(), MediaAsset.init(), Campaign.init(), Donation.init()]); // build unique indexes before tests rely on them
}

/** Uses the native driver so the audit collection can be wiped despite its immutability hooks. */
export async function clearDb(): Promise<void> {
  for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
}

export async function stopDb(): Promise<void> {
  await mongoose.disconnect();
  await server?.stop();
}

/** Creates an administrator and returns a valid bearer token for them. */
export async function loginAs(
  role: Role,
  opts: { email?: string; isActive?: boolean; identity?: Partial<VerifiedIdentity> } = {},
): Promise<{ token: string; user: IUser & { _id: mongoose.Types.ObjectId } }> {
  const email = opts.email ?? `${role.toLowerCase()}@example.org`;
  const uid = `uid-${email}`;
  const user = await User.create({ firebaseUid: uid, email, name: `Test ${role}`, role, isActive: opts.isActive ?? true });
  return { token: registerToken(uid, email, opts.identity), user: user.toObject() as never };
}
