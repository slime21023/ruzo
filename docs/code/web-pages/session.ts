import { cookieSession } from 'ruzo/web'

export const createServices = () => ({
  session: cookieSession<{ userId: string }>({
    secret: process.env.SESSION_SECRET ?? '',
    maxAge: 60 * 60 * 24,
  }),
})
