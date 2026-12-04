'use client'

import { useMutation } from '@tanstack/react-query'
import { useAccount, useSignMessage, useSwitchChain } from 'wagmi'
import { sepolia } from 'wagmi/chains'
import { deviceRequest, useDevice, type DeviceStatus } from '@/lib/device'
import { errorText } from '@/lib/hooks'

export function RememberDevice() {
  const { address } = useAccount()
  return address ? <DeviceControl key={address} user={address} /> : null
}

function DeviceControl({ user }: { user: `0x${string}` }) {
  const device = useDevice()
  const { chainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const { signMessageAsync } = useSignMessage()
  const active = !!device.expires && device.expires * 1000 > Date.now()
  const change = useMutation({
    mutationFn: async () => {
      if (active) {
        await deviceRequest('logout', { user })
        device.setStatus({ expires: null })
        return
      }
      if (chainId !== sepolia.id) await switchChainAsync({ chainId: sepolia.id })
      const { message } = await deviceRequest<{ message: string }>('challenge', { user })
      const signature = await signMessageAsync({ account: user, message })
      device.setStatus(await deviceRequest<DeviceStatus>('login', { user, signature }))
    },
  })
  if (!device.supported) return null
  return <div className="text-sm">
    <button className="btn btn-ghost" disabled={device.loading || change.isPending}
      title={active ? 'Revoke this browser session' : 'Allow Den posts and manual testnet orders for seven days'}
      onClick={() => change.mutate()}>
      {change.isPending ? 'Please wait…' : active ? 'Forget this device' : 'Remember this device'}
    </button>
    {(change.error || device.error) && <p role="alert">{errorText(change.error ?? device.error)}</p>}
  </div>
}
