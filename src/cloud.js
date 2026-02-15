const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

export const cloudEnabled = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const DEFAULT_HEADERS = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  "Content-Type": "application/json",
};

function withAuth(token) {
  return {
    ...DEFAULT_HEADERS,
    Authorization: `Bearer ${token}`,
  };
}

async function request(path, { method = "GET", body, headers = {} } = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: { ...DEFAULT_HEADERS, ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const message = data?.error_description || data?.msg || data?.message || "Request failed";
    throw new Error(message);
  }
  return data;
}

export async function cloudSignIn(email, password) {
  return request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });
}

export async function cloudSignUp(name, email, password) {
  return request("/auth/v1/signup", {
    method: "POST",
    body: { email, password, data: { name } },
  });
}

export async function cloudRefresh(refreshToken) {
  return request("/auth/v1/token?grant_type=refresh_token", {
    method: "POST",
    body: { refresh_token: refreshToken },
  });
}

export async function cloudGetUser(accessToken) {
  return request("/auth/v1/user", {
    headers: withAuth(accessToken),
  });
}

export async function cloudSignOut(accessToken) {
  await request("/auth/v1/logout", {
    method: "POST",
    headers: withAuth(accessToken),
  });
}

export async function cloudLoadAppState(accessToken, userId) {
  const query = `/rest/v1/user_app_state?user_id=eq.${encodeURIComponent(
    userId
  )}&select=state_json&limit=1`;
  const data = await request(query, {
    headers: withAuth(accessToken),
  });
  if (!Array.isArray(data) || data.length === 0) return null;
  return data[0]?.state_json || null;
}

export async function cloudSaveAppState(accessToken, userId, state) {
  await request("/rest/v1/user_app_state?on_conflict=user_id", {
    method: "POST",
    headers: {
      ...withAuth(accessToken),
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: [
      {
        user_id: userId,
        state_json: state,
        updated_at: new Date().toISOString(),
      },
    ],
  });
}

export async function cloudDeleteAppState(accessToken, userId) {
  await request(`/rest/v1/user_app_state?user_id=eq.${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: {
      ...withAuth(accessToken),
      Prefer: "return=minimal",
    },
  });
}

export async function cloudDeleteAccount(accessToken) {
  // Uses Edge Function with service-role access to remove auth user safely.
  await request("/functions/v1/delete-account", {
    method: "POST",
    headers: withAuth(accessToken),
  });
}
