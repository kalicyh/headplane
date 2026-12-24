import { data, Form, redirect, useNavigation } from "react-router";

import Button from "~/components/button";
import CodeBlock from "~/components/code-block";
import { authContext } from "~/server/context";
import { ActionError } from "~/server/web/actions";

import { SignedIn } from "../auth/login/shell";
import type { Route } from "./+types/page";
import { personalAccess } from "./access";
import { personalAction } from "./actions";

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

export async function loader(args: Route.LoaderArgs) {
  try {
    await args.context.get(authContext).require(args.request);
  } catch {
    return redirect("/login");
  }

  try {
    const { principal, api, user, server } = await personalAccess(args);
    const account = {
      name: principal.profile.name,
      email: principal.profile.email,
      username: user?.name ?? principal.profile.username,
    };
    if (!user) return data({ account, server, linked: false as const }, { headers: headers() });

    const [nodes, keys] = await Promise.all([
      api.nodes.list(),
      api.preAuthKeys.listForUser(user.id),
    ]);
    return data(
      {
        account,
        linked: true as const,
        devices: nodes
          .filter((node) => node.user?.id === user.id && node.tags.length === 0)
          .map((node) => ({
            id: node.id,
            name: node.givenName,
            addresses: node.ipAddresses,
            online: node.online,
          })),
        keys: keys
          .filter((key) => !key.aclTags?.length)
          .map(({ id, createdAt, expiration, reusable, ephemeral, used }) => ({
            id,
            createdAt,
            expiration,
            reusable,
            ephemeral,
            used,
            expired: Date.parse(expiration) <= Date.now(),
          })),
      },
      { headers: headers() },
    );
  } catch (error) {
    if (error instanceof ActionError) throw data(error.message, { status: error.status });
    throw error;
  }
}

export const action = personalAction;

export default function PersonalPage({ loaderData, actionData }: Route.ComponentProps) {
  const { account } = loaderData;
  const pending = useNavigation().state !== "idle";
  const newKey = actionData?.ok ? actionData.data?.key : undefined;

  return (
    <main className="container mx-auto max-w-3xl space-y-8 px-4 py-8">
      <header>
        <h1 className="text-2xl font-semibold">个人自助</h1>
        <p className="text-muted mt-2">
          {account.name} {account.username && <>· {account.username}</>}
        </p>
        {account.email && <p className="text-muted">{account.email}</p>}
      </header>
      {loaderData.linked ? (
        <>
          <section aria-labelledby="personal-devices" className="space-y-3">
            <h2 className="text-lg font-semibold" id="personal-devices">
              我的设备
            </h2>
            {loaderData.devices.length === 0 ? (
              <p className="text-muted">还没有个人设备。</p>
            ) : (
              <ul className="border-line divide-line divide-y rounded-md border">
                {loaderData.devices.map((device) => (
                  <li
                    className="flex flex-wrap items-center justify-between gap-3 p-3"
                    key={device.id}
                  >
                    <span>
                      <strong>{device.name}</strong>
                      <span className="text-muted block text-sm">
                        {device.addresses.join(" · ")}
                      </span>
                    </span>
                    <span className="text-sm">{device.online ? "在线" : "离线"}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="personal-keys" className="space-y-3">
            <h2 className="text-lg font-semibold" id="personal-keys">
              我的预授权密钥
            </h2>
            <Form className="flex flex-wrap items-end gap-4" method="POST">
              <label className="flex flex-col gap-1">
                有效期（天）
                <input
                  className="border-line focus-ring w-24 rounded-md border px-2 py-1"
                  defaultValue={1}
                  min={1}
                  name="expiry"
                  required
                  type="number"
                />
              </label>
              <label className="flex items-center gap-2 py-2">
                <input name="reusable" type="checkbox" />
                可重复使用
              </label>
              <label className="flex items-center gap-2 py-2">
                <input name="ephemeral" type="checkbox" />
                临时设备
              </label>
              <Button
                disabled={pending}
                name="intent"
                type="submit"
                value="create"
                variant="primary"
              >
                创建密钥
              </Button>
            </Form>
            {newKey && (
              <div>
                <p className="mb-1">请复制新密钥，离开页面后将无法再次查看完整值。</p>
                <CodeBlock>{newKey}</CodeBlock>
              </div>
            )}
            {actionData && !actionData.ok && (
              <p role="alert">{Object.values(actionData.errors).join(" ")}</p>
            )}
            {actionData?.ok && !newKey && <p role="status">密钥已作废。</p>}
            {loaderData.keys.length === 0 ? (
              <p className="text-muted">还没有预授权密钥。</p>
            ) : (
              <ul className="border-line divide-line divide-y rounded-md border">
                {loaderData.keys.map((key) => (
                  <li
                    className="flex flex-wrap items-center justify-between gap-3 p-3"
                    key={key.id}
                  >
                    <div>
                      <span>
                        密钥 #{key.id} · {key.reusable ? "可重复使用" : "一次性"}
                        {key.ephemeral ? " · 临时设备" : ""}
                      </span>
                      <span className="text-muted block text-sm" suppressHydrationWarning>
                        {key.expired ? "已过期" : key.used && !key.reusable ? "已使用" : "可使用"} ·{" "}
                        {new Date(key.expiration).toLocaleString()}
                      </span>
                    </div>
                    {!key.expired && (!key.used || key.reusable) && (
                      <Form method="POST">
                        <input name="key_id" type="hidden" value={key.id} />
                        <Button disabled={pending} name="intent" type="submit" value="expire">
                          作废
                        </Button>
                      </Form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">连接首台设备</h2>
          <p className="text-muted">
            在 Tailscale 客户端连接此服务，使用同一个 Gitea 账号完成首次注册，再刷新此页。
          </p>
          <CodeBlock>{`tailscale up --login-server=${loaderData.server}`}</CodeBlock>
        </section>
      )}
      <SignedIn name={account.name} />
    </main>
  );
}
