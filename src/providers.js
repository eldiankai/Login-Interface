const definitions = {
  google: {
    label: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    profile: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
    map: data => ({ id: data.sub, email: data.email, emailVerified: data.email_verified === true, name: data.name, avatar: data.picture })
  },
  github: {
    label: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    profile: 'https://api.github.com/user',
    scope: 'read:user user:email',
    map: data => ({ id: String(data.id), email: data.email, emailVerified: false, name: data.name || data.login, avatar: data.avatar_url })
  },
  discord: {
    label: 'Discord',
    authorize: 'https://discord.com/oauth2/authorize',
    token: 'https://discord.com/api/oauth2/token',
    profile: 'https://discord.com/api/users/@me',
    scope: 'identify email',
    map: data => ({ id: data.id, email: data.email, emailVerified: data.verified === true, name: data.global_name || data.username, avatar: data.avatar ? `https://cdn.discordapp.com/avatars/${data.id}/${data.avatar}.png` : null })
  },
  linkedin: {
    label: 'LinkedIn',
    authorize: 'https://www.linkedin.com/oauth/v2/authorization',
    token: 'https://www.linkedin.com/oauth/v2/accessToken',
    profile: 'https://api.linkedin.com/v2/userinfo',
    scope: 'openid profile email',
    map: data => ({ id: data.sub, email: data.email, emailVerified: data.email_verified === true, name: data.name, avatar: data.picture })
  },
  microsoft: {
    label: 'Microsoft',
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    profile: 'https://graph.microsoft.com/oidc/userinfo',
    scope: 'openid profile email User.Read',
    map: data => ({ id: data.sub, email: data.email, emailVerified: false, name: data.name, avatar: null })
  }
};

export function getProvider(name) {
  const definition = definitions[name];
  if (!definition) return null;
  const prefix = name.toUpperCase();
  const clientId = process.env[`${prefix}_CLIENT_ID`];
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`];
  if (!clientId || !clientSecret) return null;
  return { ...definition, name, clientId, clientSecret };
}

export function enabledProviders() {
  return Object.keys(definitions).filter(name => getProvider(name)).map(name => ({
    id: name, label: definitions[name].label
  }));
}
