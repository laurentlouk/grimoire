export async function lazy() {
  const { disconnect } = await import('../session')
  return disconnect('t')
}
