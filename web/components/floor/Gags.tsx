'use client'

// What each persona wears on its head: the one running joke a broker keeps. No props, no motion.

export function HeadGear({ persona, hair, skin }: { persona: string; hair: string; skin: string }) {
  const hairMat = <meshStandardMaterial color={hair} roughness={0.85} />
  // Accessories were drawn for a head of radius 0.2; the bobblehead is 0.27.
  const S = 1.35
  switch (persona) {
    case 'train':
      return (
        <group scale={S}>
          <mesh position={[0, 0.15, -0.01]} scale={[1, 0.45, 1]}>
            <sphereGeometry args={[0.19, 16, 10]} />
            {hairMat}
          </mesh>
          <mesh position={[0, 0.1, 0]} rotation-x={Math.PI / 2 - 0.12}>
            <torusGeometry args={[0.198, 0.025, 8, 28]} />
            <meshStandardMaterial color="#ffffff" roughness={0.9} />
          </mesh>
        </group>
      )
    case 'knife':
      return (
        <group scale={S}>
          {[
            [-0.08, 0.17, 0],
            [0.06, 0.18, 0.03],
            [0, 0.19, -0.06],
            [0.12, 0.14, -0.02],
            [-0.13, 0.12, -0.04],
          ].map((q, i) => (
            <mesh key={i} position={q as [number, number, number]}>
              <sphereGeometry args={[0.08, 10, 8]} />
              {hairMat}
            </mesh>
          ))}
          <mesh position={[0.11, -0.06, 0.165]} rotation-z={0.5}>
            <boxGeometry args={[0.08, 0.03, 0.01]} />
            <meshStandardMaterial color="#f5d0a9" />
          </mesh>
          <mesh position={[-0.18, 0.08, 0.08]} scale={[0.6, 1, 0.6]}>
            <sphereGeometry args={[0.03, 8, 8]} />
            <meshStandardMaterial color="#ffffff" />
          </mesh>
        </group>
      )
    case 'ath':
      return (
        <group>
          <group scale={S}>
            <mesh position={[0, 0.04, -0.03]} scale={[1.12, 1.05, 1.08]}>
              <sphereGeometry args={[0.2, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.6]} />
              {hairMat}
            </mesh>
          </group>
          {/* smug: heavy eyelids over the googly eyes, one eyebrow up */}
          {[-0.1, 0.1].map((x) => (
            <mesh key={x} position={[x, 0.06, 0.22]} rotation-x={-0.5}>
              <sphereGeometry args={[0.08, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial color={skin} roughness={0.65} />
            </mesh>
          ))}
          <mesh position={[0.1, 0.17, 0.25]} rotation-z={0.35}>
            <boxGeometry args={[0.1, 0.018, 0.02]} />
            <meshStandardMaterial color={hair} />
          </mesh>
          {[-0.1, 0.1].map((x) => (
            <mesh key={`g${x}`} position={[x, 0.06, 0.3]}>
              <torusGeometry args={[0.082, 0.01, 6, 20]} />
              <meshStandardMaterial color="#111" />
            </mesh>
          ))}
          <mesh position={[0, 0.065, 0.31]}>
            <boxGeometry args={[0.04, 0.01, 0.01]} />
            <meshStandardMaterial color="#111" />
          </mesh>
        </group>
      )
    case 'moon':
      return (
        <group scale={S}>
          <mesh position={[0, 0.07, -0.02]} scale={[1.06, 0.9, 1.06]}>
            <sphereGeometry args={[0.2, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
            {hairMat}
          </mesh>
          <mesh position={[0, 0.22, -0.1]}>
            <sphereGeometry args={[0.09, 14, 12]} />
            {hairMat}
          </mesh>
          {Array.from({ length: 9 }, (_, i) => {
            const a = (-70 + i * (140 / 8)) * (Math.PI / 180)
            return (
              <mesh key={i} position={[Math.sin(a) * 0.15, -0.2 - Math.cos(a) * 0.02, Math.cos(a) * 0.15]}>
                <sphereGeometry args={[0.022, 8, 8]} />
                <meshStandardMaterial color="#fffaf0" roughness={0.2} />
              </mesh>
            )
          })}
        </group>
      )
    case 'martingale':
      return (
        <group scale={S}>
          <mesh position={[0, 0.12, -0.02]} scale={[1, 0.5, 1]}>
            <sphereGeometry args={[0.19, 16, 10]} />
            {hairMat}
          </mesh>
          <mesh position={[0, 0.1, 0]} rotation-x={Math.PI / 2 - 0.1}>
            <torusGeometry args={[0.2, 0.018, 6, 28]} />
            <meshStandardMaterial color="#0e1a2b" />
          </mesh>
          <mesh position={[0, 0.1, 0.17]} rotation-x={0.35}>
            <cylinderGeometry args={[0.2, 0.2, 0.012, 24, 1, false, -Math.PI / 2, Math.PI]} />
            <meshStandardMaterial color="#1f9d55" transparent opacity={0.85} />
          </mesh>
        </group>
      )
    default:
      return (
        <mesh position={[0, 0.1, -0.02]} scale={[1.04, 0.8, 1.04]}>
          <sphereGeometry args={[0.27, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
          {hairMat}
        </mesh>
      )
  }
}
