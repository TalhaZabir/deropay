import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@deropay/shared';
import { DatabaseService } from '../../database/database.service';
import { AuthUserContext, PERMISSIONS_KEY, PUBLIC_KEY, ROLES_KEY } from './auth.decorators';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly db: DatabaseService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const authHeader: string | undefined = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing or invalid Authorization header');
    }

    const token = authHeader.slice(7).trim();
    let payload: { sub: string; sid: string; type?: string };
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: process.env.JWT_ACCESS_SECRET || 'change_me_dev_access_secret_at_least_32_chars_long',
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    if (payload.type && payload.type !== 'access') {
      throw new UnauthorizedException('Invalid token type');
    }

    const sessionRes = await this.db.query<{
      session_id: string;
      is_revoked: boolean;
      expires_at: Date;
      user_id: string;
      phone_number: string;
      full_name: string;
      user_status: string;
    }>(
      `SELECT s.session_id, s.is_revoked, s.expires_at, u.user_id, u.phone_number, u.full_name, u.status AS user_status
       FROM user_sessions s
       JOIN users u ON u.user_id = s.user_id
       WHERE s.session_id = $1 AND s.user_id = $2`,
      [payload.sid, payload.sub],
    );

    const session = sessionRes.rows[0];
    if (!session || session.is_revoked || new Date(session.expires_at) <= new Date()) {
      throw new UnauthorizedException('Session has been revoked or expired');
    }
    if (session.user_status === 'SUSPENDED' || session.user_status === 'DEACTIVATED') {
      throw new ForbiddenException(`Account is ${session.user_status}`);
    }

    const [merchantRes, agentRes, adminRes] = await Promise.all([
      this.db.query<{ merchant_id: string; verification_status: string }>(
        'SELECT merchant_id, verification_status FROM merchants WHERE user_id = $1',
        [session.user_id],
      ),
      this.db.query<{ agent_id: string; verification_status: string }>(
        'SELECT agent_id, verification_status FROM agents WHERE user_id = $1',
        [session.user_id],
      ),
      this.db.query<{ admin_id: string; role_name: string; is_active: boolean }>(
        `SELECT a.admin_id, r.role_name, a.is_active
         FROM admin_users a
         JOIN admin_roles r ON r.role_id = a.role_id
         WHERE a.user_id = $1`,
        [session.user_id],
      ),
    ]);

    const roles: Role[] = [Role.CUSTOMER];
    let merchantId: string | null = null;
    let agentId: string | null = null;
    let adminId: string | null = null;
    let adminRole: string | null = null;
    let permissions: string[] = [];

    if (merchantRes.rows[0]?.verification_status === 'APPROVED') {
      roles.push(Role.MERCHANT);
      merchantId = merchantRes.rows[0].merchant_id;
    } else if (merchantRes.rows[0]) {
      merchantId = merchantRes.rows[0].merchant_id;
    }

    if (agentRes.rows[0]?.verification_status === 'APPROVED') {
      roles.push(Role.AGENT);
      agentId = agentRes.rows[0].agent_id;
    } else if (agentRes.rows[0]) {
      agentId = agentRes.rows[0].agent_id;
    }

    if (adminRes.rows[0]?.is_active) {
      adminId = adminRes.rows[0].admin_id;
      adminRole = adminRes.rows[0].role_name;
      roles.push(adminRole as Role);
      const perms = await this.db.query<{ permission_key: string }>(
        `SELECT p.permission_key
         FROM admin_role_permissions rp
         JOIN admin_permissions p ON p.permission_id = rp.permission_id
         JOIN admin_roles r ON r.role_id = rp.role_id
         WHERE r.role_name = $1`,
        [adminRole],
      );
      permissions = perms.rows.map((p) => p.permission_key);
    }

    const userContext: AuthUserContext = {
      userId: session.user_id,
      sessionId: session.session_id,
      phoneNumber: session.phone_number,
      fullName: session.full_name,
      roles,
      adminId,
      adminRole,
      permissions,
      merchantId,
      agentId,
    };

    req.user = userContext;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPerms = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles?.length && !requiredPerms?.length) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthUserContext | undefined;
    if (!user) return false;

    if (user.roles.includes(Role.SUPER_ADMIN)) {
      return true;
    }

    if (requiredRoles?.length) {
      const hasRole = requiredRoles.some((r) => user.roles.includes(r));
      if (!hasRole) {
        throw new ForbiddenException('Insufficient role privileges');
      }
    }

    if (requiredPerms?.length) {
      const hasPerms = requiredPerms.every((p) => user.permissions.includes(p));
      if (!hasPerms) {
        throw new ForbiddenException('Missing required permission');
      }
    }

    return true;
  }
}
