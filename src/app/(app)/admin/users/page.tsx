"use client";
import { useState } from "react";
import { api, ApiClientError, useApi } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Badge, Button, Card, cx, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, useToast } from "@/components/ui";

type User = {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "USER";
  department: string | null;
  active: boolean;
  createdAt: string;
  _count: { bookings: number };
};

export default function UsersAdminPage() {
  const { user: me } = useApp();
  const { data, loading, reload } = useApi<User[]>("/api/users");
  const [form, setForm] = useState<Partial<User> & { password?: string } | null>(null);
  const toast = useToast();

  async function toggleActive(u: User) {
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: { active: !u.active } });
      toast(u.active ? `${u.name} deactivated — they can no longer sign in.` : `${u.name} reactivated.`);
      reload();
    } catch (e) {
      toast((e as ApiClientError).message, "error");
    }
  }

  return (
    <div>
      <PageHeader
        title="Users"
        subtitle="Deactivated users keep their booking history but can't sign in."
        actions={<Button onClick={() => setForm({ role: "USER" })}>Add user</Button>}
      />
      {loading && !data ? (
        <Spinner />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Department</th>
                <th className="px-4 py-2.5 font-medium">Role</th>
                <th className="px-4 py-2.5 font-medium">Bookings</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.map((u) => (
                <tr key={u.id} className={cx(!u.active && "opacity-50")}>
                  <td className="px-4 py-3">
                    <div className="font-medium">
                      {u.name} {!u.active && <Badge tone="CANCELLED">Inactive</Badge>}
                    </div>
                    <div className="text-xs text-slate-500">{u.email}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{u.department ?? "—"}</td>
                  <td className="px-4 py-3">
                    <Badge>{u.role}</Badge>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{u._count.bookings}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Button size="sm" variant="secondary" onClick={() => setForm(u)}>
                      Edit
                    </Button>{" "}
                    {u.id !== me.id && (
                      <Button size="sm" variant="ghost" onClick={() => toggleActive(u)}>
                        {u.active ? "Deactivate" : "Reactivate"}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {form && (
        <UserForm
          initial={form}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function UserForm({ initial, onClose, onSaved }: { initial: Partial<User>; onClose: () => void; onSaved: () => void }) {
  const [u, setU] = useState({ ...initial, password: "" });
  const [error, setError] = useState<ApiClientError | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const editing = !!initial.id;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = { name: u.name, role: u.role, department: u.department || null, ...(u.password && { password: u.password }) };
      if (editing) await api(`/api/users/${u.id}`, { method: "PATCH", body });
      else await api("/api/users", { body: { ...body, email: u.email } });
      toast(editing ? "User updated." : `${u.name} added. Share their temporary password with them.`);
      onSaved();
    } catch (err) {
      setError(err as ApiClientError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={editing ? `Edit ${initial.name}` : "Add user"}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Full name">
          <Input value={u.name ?? ""} onChange={(e) => setU({ ...u, name: e.target.value })} required />
        </Field>
        <Field label="Email">
          <Input type="email" value={u.email ?? ""} disabled={editing} onChange={(e) => setU({ ...u, email: e.target.value })} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Department" hint="Used for department-restricted resources">
            <Input value={u.department ?? ""} onChange={(e) => setU({ ...u, department: e.target.value })} />
          </Field>
          <Field label="Role">
            <Select value={u.role} onChange={(e) => setU({ ...u, role: e.target.value as User["role"] })}>
              <option value="USER">Employee</option>
              <option value="ADMIN">Admin</option>
            </Select>
          </Field>
        </div>
        <Field label={editing ? "Reset password" : "Temporary password"} hint={editing ? "Leave blank to keep current" : "At least 8 characters"}>
          <Input type="text" value={u.password} onChange={(e) => setU({ ...u, password: e.target.value })} required={!editing} minLength={8} />
        </Field>
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {editing ? "Save" : "Add user"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
