import { redirect } from 'next/navigation';
import { createClient, getUser, getUserPermissions } from '@campuz360/auth/server';
import { Badge, Button, Card, Input, ModuleChrome } from '@campuz360/ui';
import {
  groupAssignmentsByUser,
  type FormattedRoleAssignment,
  type RoleAssignmentRow,
} from '../../lib/roles';
import { assignRoleAction, suspendUserAction } from '../actions';
import { revokeRoleAction } from './actions';

export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await getUser();
  if (!user) redirect('/login');
  const { q } = await searchParams;
  const supabase = await createClient();
  const permissions = await getUserPermissions(user.id);
  const isAdmin = permissions.includes('nexus.admin');

  let query = supabase
    .from('profiles')
    .select('id, display_name, email, is_active')
    .order('display_name')
    .limit(20);
  if (q) query = query.ilike('display_name', `%${q}%`);
  const { data: profiles } = await query;

  let roles: { id: string; key: string; name: string }[] = [];
  let assignmentsByUser = new Map<string, FormattedRoleAssignment[]>();

  if (isAdmin) {
    const { data: roleRows } = await supabase.from('roles').select('id, key, name').order('name');
    roles = roleRows ?? [];

    const profileIds = (profiles ?? []).map((p) => p.id);
    if (profileIds.length > 0) {
      const { data: assignmentRows } = await supabase
        .from('user_roles')
        .select('id, user_id, module_scope, org_unit_id, roles(key, name), org_units(name)')
        .in('user_id', profileIds);
      assignmentsByUser = groupAssignmentsByUser((assignmentRows ?? []) as RoleAssignmentRow[]);
    }
  }

  return (
    <ModuleChrome
      title="Nexus"
      emoji="🔐"
      color="#00b3ee"
      homeHref="/nexus"
      nav={[{ href: '/nexus', label: 'Dashboard' }]}
    >
      <h1 className="mb-4 text-3xl font-extrabold">User directory</h1>
      <form className="mb-6 flex gap-2">
        <Input name="q" placeholder="Search by name" defaultValue={q} />
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <div className="space-y-3">
        {(profiles ?? []).map((p) => {
          const userAssignments = isAdmin ? (assignmentsByUser.get(p.id) ?? []) : [];

          return (
            <Card key={p.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-2">
                  <div>
                    <p className="font-bold">{p.display_name}</p>
                    <p className="text-sm text-mut">{isAdmin ? p.email : 'Public profile'}</p>
                    {!p.is_active ? <Badge tone="warn">Suspended</Badge> : null}
                  </div>
                  {isAdmin ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {userAssignments.length > 0 ? (
                        userAssignments.map((assignment) => (
                          <div key={assignment.id} className="inline-flex items-center gap-1">
                            <Badge>
                              {assignment.roleName} · {assignment.scopeLabel}
                            </Badge>
                            <form action={revokeRoleAction}>
                              <input type="hidden" name="userRoleId" value={assignment.id} />
                              <Button
                                type="submit"
                                size="sm"
                                variant="ghost"
                                className="h-6 px-2 text-xs"
                                aria-label={`Revoke ${assignment.roleName} (${assignment.scopeLabel}) for ${p.display_name || p.email}`}
                              >
                                Revoke
                              </Button>
                            </form>
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-mut">No roles assigned</p>
                      )}
                    </div>
                  ) : null}
                </div>
                {isAdmin ? (
                  <div className="flex flex-wrap gap-2">
                    <form action={assignRoleAction} className="flex flex-wrap gap-2">
                      <input type="hidden" name="userId" value={p.id} />
                      <select name="roleId" className="rounded-xl border border-line px-2 text-sm">
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </select>
                      <Input name="moduleScope" placeholder="module scope (optional)" className="w-40" />
                      <Button type="submit" size="sm">Grant role</Button>
                    </form>
                    <form action={suspendUserAction}>
                      <input type="hidden" name="userId" value={p.id} />
                      <Button type="submit" size="sm" variant="danger">Suspend</Button>
                    </form>
                  </div>
                ) : null}
              </div>
            </Card>
          );
        })}
      </div>
    </ModuleChrome>
  );
}
