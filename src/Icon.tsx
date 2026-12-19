import { createSignal, Show } from 'solid-js'

export function Icon(props: { url?: string; icon?: string }) {
  const [failed, setFailed] = createSignal<string>()
  return (
    <Show
      when={props.url && props.url !== failed()}
      fallback={<i class={props.icon ?? 'i-ph-globe'} />}
    >
      <img
        src={props.url}
        referrerpolicy="no-referrer"
        class="favicon"
        alt=""
        onError={() => setFailed(props.url)}
      />
    </Show>
  )
}
