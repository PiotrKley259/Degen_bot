'use client'

import { useMutation } from '@tanstack/react-query'
import { useAccount } from 'wagmi'
import { useDevice } from '@/lib/device'
import { errorText } from '@/lib/hooks'

export function RememberDevice() {
  const { address } = useAccount()
  return address ? <DeviceControl key={address} /> : null
}

function DeviceControl() {
  const device = useDevice()
  const active = !!device.expires && device.expires * 1000 > Date.now()
  const change = useMutation({
    mutationFn: async () => { if (active) await device.forget(); else await device.remember() },
  })
  if (!device.supported) return <span className="text-xs text-muted">Open DegenBot over HTTPS to remember this device.</span>
  return <div className="text-sm">
    <button className="btn btn-ghost" disabled={device.loading || change.isPending}
      title={active ? 'Revoke this browser session' : 'Sign in once for seven days of chat, testnet orders and bot management'}
      onClick={() => change.mutate()}>
      {change.isPending ? 'Please wait…' : active ? 'Forget this device' : 'Remember this device'}
    </button>
    {(change.error || device.error) && <p role="alert">{errorText(change.error ?? device.error)}</p>}
  </div>
}
