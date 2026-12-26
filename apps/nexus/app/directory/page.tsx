import { redirect } from 'next/navigation';
import { createClient, getUser, getUserPermissions } from '@campuz360/auth/server';
import { Badge, Button, Card, EmptyState, Input, ModuleChrome } from '@campuz360/ui';
import {
  DIRECTORY_PAGE_SIZE,
  type DirectoryProfile,
  buildAdminSearchFilter,
  buildDirectoryHref,
  escapeIlikePattern,
  getDirectorySelectColumns,
  getPaginationRange,
  getTotalPages,
  parseDirectoryParams,
  sanitizeDirectoryRows,
} from '../../lib/directory';
import {
  groupAssignmentsByUser,
  type FormattedRoleAssignment,
  type RoleAssignmentRow,
} from '../../lib/roles';
import { assignRoleAction, suspendUserAction } from '../actions';
import { revokeRoleAction } from './actions';
import { DirectoryPagination } from './DirectoryPagination';
import { DirectorySearch } from './DirectorySearch';

export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
}) {
  const user = await getUser();
  if (!user) redirect('/login');

  const { query, page } = parseDirectoryParams(await searchParams);
  const { from, to } = getPaginationRange(page, DIRECTORY_PAGE_SIZE);
  const supabase = await createClient();
  const permissions = await getUserPermissions(user.id);
  const isAdmin = permissions.includes('nexus.admin');

  let profileQuery = supabase
    .from('profiles')
    .select(getDirectorySelectColumns(isAdmin), { count: 'exact' })
    .order('display_name', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to);

  if (query) {
    const adminFilter = isAdmin ? buildAdminSearchFilter(query) : null;
    profileQuery = adminFilter
      ? profileQuery.or(adminFilter)
      : profileQuery.ilike('display_name', `%${escapeIlikePattern(query)}%`);
  }

  const { data: rawProfiles, count, error } = await profileQuery.returns<DirectoryProfile[]>();
  const totalCount = count ?? 0;
  const totalPages = getTotalPages(totalCount, DIRECTORY_PAGE_SIZE);

  if (!error && totalCount > 0 && page > totalPages) {
    redirect(buildDirectoryHref({ q: query, page: totalPages }));
  }

  const profiles = sanitizeDirectoryRows(rawProfiles ?? [], isAdmin);
  let roles: { id: string; key: string; name: string }[] = [];
  let assignmentsByUser = new Map<string, FormattedRoleAssignment[]>();

  if (isAdmin) {
    const { data: roleRows } = await supabase.from('roles').select('id, key, name').order('name');
    roles = roleRows ?? [];
    const profileIds = profiles.map((p) => p.id);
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
      <DirectorySearch initialQuery={query} isAdmin={isAdmin} />
      {error ? (
        <EmptyState title="Unable to load directory" description="Please try again in a moment." />
      ) : profiles.length === 0 ? (
        <EmptyState
          title={query ? 'No matching users' : 'No users found'}
          description={
            query
              ? isAdmin
                ? `No users matched "${query}" by display name or email. Try a different search or clear the filter.`
                : `No users matched "${query}" by display name. Try a different search or clear the filter.`
              : 'User profiles will appear here once accounts are created.'
          }
        />
      ) : (
        <>
          <div className="space-y-3">
            {profiles.map((p) => {
              const userAssignments = isAdmin ? (assignmentsByUser.get(p.id) ?? []) : [];
              return (
                <Card key={p.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-2">
                      <div>
                        <p className="font-bold">{p.display_name}</p>
                        <p className="text-sm text-mut">
                          {isAdmin ? (p.email ?? 'No email') : 'Public profile'}
                        </p>
                        {!p.is_active ? <Badge tone="warn">Suspended</Badge> : null}
                      </div>
                      {isAdmin ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {userAssignments.length > 0 ? (
                            userAssignments.map((assignment) => (
                              <div key={assignment.id} className="inline-flex items-center gap-1">
                                <Badge>{assignment.roleName} · {assignment.scopeLabel}</Badge>
                                <form action={revokeRoleAction}>
                                  <input type="hidden" name="userRoleId" value={assignment.id} />
                                  <Button
                                    type="submit"
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-2 text-xs"
                                    aria-label={`Revoke ${assignment.roleName} (${assignment.scopeLabel}) for ${p.display_name || p.email || 'user'}`}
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
          <DirectoryPagination
            page={page}
            totalPages={totalPages}
            totalCount={totalCount}
            pageSize={DIRECTORY_PAGE_SIZE}
            query={query}
          />
        </>
      )}
    </ModuleChrome>
  );
}
