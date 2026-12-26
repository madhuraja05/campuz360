'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient, getUser, userHasPermission } from '@campuz360/auth/server';

const revokeRoleSchema = z.object({
  userRoleId: z.string().uuid(),
});

export async function revokeRoleAction(formData: FormData): Promise<void> {
  const user = await getUser();
  if (!user) return;
  if (!(await userHasPermission(user.id, 'nexus.admin'))) return;

  const parsed = revokeRoleSchema.safeParse({
    userRoleId: formData.get('userRoleId'),
  });
  if (!parsed.success) return;

  const supabase = await createClient();
  const { data: revoked, error } = await supabase
    .from('user_roles')
    .delete()
    .eq('id', parsed.data.userRoleId)
    .select('id, user_id, role_id, module_scope, org_unit_id')
    .maybeSingle();
  if (error || !revoked) return;

  await supabase.from('audit_events').insert({
    actor_id: user.id,
    target_id: revoked.user_id,
    action: 'role.revoke',
    meta: {
      userRoleId: revoked.id,
      roleId: revoked.role_id,
      moduleScope: revoked.module_scope,
      orgUnitId: revoked.org_unit_id,
    },
  });

  revalidatePath('/directory');
  revalidatePath('/nexus/directory');
  revalidatePath('/nexus/admin/roles');
}
