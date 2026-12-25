import type { HydratedDocument } from "mongoose";
import type { Permission, Role } from "../../constants/permissions";
import type { IUser } from "./user.model";

/** Public shape of an administrator. Never includes the Firebase uid. */
export interface UserDto {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionDto extends UserDto {
  permissions: readonly Permission[];
}

export const toUserDto = (u: HydratedDocument<IUser>): UserDto => ({
  id: String(u._id),
  email: u.email,
  name: u.name,
  role: u.role,
  isActive: u.isActive,
  lastLoginAt: u.lastLoginAt ?? null,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});
