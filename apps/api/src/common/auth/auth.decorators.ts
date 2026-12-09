import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '@deropay/shared';

export interface AuthUserContext {
  userId: string;
  sessionId: string;
  phoneNumber: string;
  fullName: string;
  roles: Role[];
  adminId?: string | null;
  adminRole?: string | null;
  permissions: string[];
  merchantId?: string | null;
  agentId?: string | null;
}

export const ROLES_KEY = 'deropay_roles';
export const PERMISSIONS_KEY = 'deropay_permissions';
export const PUBLIC_KEY = 'deropay_public';

export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export const CurrentUser = createParamDecorator(
  (data: keyof AuthUserContext | undefined, ctx: ExecutionContext) => {
    const req = ctx.switchToHttp().getRequest();
    const user = req.user as AuthUserContext | undefined;
    return data ? user?.[data] : user;
  },
);
