<script setup lang="ts">
import { shallowRef } from "vue"
import { initialModel, operationNames, operations } from "./ops.ts"

const props = defineProps<{ count: number }>()
const model = shallowRef(initialModel(props.count))
const remove = (id: number) => {
  model.value = { rows: model.value.rows.filter(row => row.id !== id), selected: model.value.selected }
}
</script>

<template>
  <main>
    <div><button v-for="name in operationNames" :key="name" type="button" @click="model = operations[name](model)">{{ name }}</button></div>
    <ul>
      <li v-for="row in model.rows" :key="row.id" :class="row.id === model.selected ? 'on' : ''">
        <span>{{ row.id }}</span><span>{{ row.label }}</span><button @click="remove(row.id)">x</button>
      </li>
    </ul>
  </main>
</template>
