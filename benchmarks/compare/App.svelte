<script lang="ts">
  import { initialModel, operationNames, operations, type Model } from "./ops.ts"

  let { count }: { count: number } = $props()
  // $state.raw, like Vue's shallowRef: every operation returns a new immutable model.
  let model: Model = $state.raw(initialModel(count))
  const remove = (id: number) => { model = { rows: model.rows.filter(row => row.id !== id), selected: model.selected } }
</script>

<main>
  <div>{#each operationNames as name (name)}<button type="button" onclick={() => (model = operations[name](model))}>{name}</button>{/each}</div>
  <ul>
    {#each model.rows as row (row.id)}
      <li class={row.id === model.selected ? "on" : ""}><span>{row.id}</span><span>{row.label}</span><button onclick={() => remove(row.id)}>x</button></li>
    {/each}
  </ul>
</main>
