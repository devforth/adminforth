<template>
    <div v-if="isInitFinished" class="inline-flex rounded-default shadow-control" role="group">
        <button v-for="button in buttons" :key="`${button}-button-controll`" 
            :disabled="slotProps[button].disabled"
            class="inline-flex items-center text-sm font-medium border-t border-b border-r border-border-control focus-visible:z-10 focus-visible:ring-[3px] disabled:opacity-50 disabled:cursor-not-allowed"
            :class="[
                buttonsStyles[button] === 'rounded' ? 'border rounded-default' 
                : buttonsStyles[button] === 'rounded-left' ? 'border rounded-s-default' 
                : buttonsStyles[button] === 'rounded-right' ? 'border rounded-e-default border-l-surface focus-visible:border-l-border-control'
                : buttonsStyles[button] === 'no-rounded' ? 'border border-l-surface focus-visible:border-l-border-control'
                : buttonsStyles[button] === 'rounded-left-with-right-border' ? 'border rounded-s-default' : '',
                (button === activeButton || props.solidColor === true) ? 'bg-surface-fill text-text-strong focus-visible:ring-ring'
                                        :'text-text-secondary bg-surface focus-visible:ring-ring hover:bg-surface-hover hover:text-text-strong'
            ]"
            @click="setActiveButton(button)"
        >
            <slot :name="`button:${button}`"></slot>
        </button>
    </div>
</template>

<script lang="ts" setup>
    import { onMounted, useSlots, reactive, ref, type Ref } from 'vue';

    const buttons : Ref<string[]> = ref([]);
    const buttonsStyles : Ref<Record<string, string>> = ref({});
    const activeButton = ref('');
    const slotProps = reactive<Record<string, any>>({});
    const isInitFinished = ref(false);
    
    const emits = defineEmits(['update:modelValue']);

    const props = defineProps<{
        solidColor?: boolean;
        modelValue?: string;
    }>();
    
    onMounted(() => {
        const slots = useSlots();
        buttons.value = Object.keys(slots).reduce((tbs: string[], tb: string) => {
        if (tb.startsWith('button:')) {
            tbs.push(tb.replace('button:', ''));
        }
        return tbs;
        }, []);
        if (buttons.value.length > 0) {
            activeButton.value = buttons.value.find((button) => button === props.modelValue) ?? buttons.value[0];
        }
        for (const button of buttons.value) {
            const temp = {
                [button]: getButtonsClasses(button)
            }
            buttonsStyles.value = { ...buttonsStyles.value, ...temp };
            const slot = slots[`button:${button}`];
            if (slot && slot()[0]?.props) {
                slotProps[button] = slot()[0].props;
            } else {
                slotProps[button] = {};
            }
            if (slotProps[button]?.disabled === undefined) {
                slotProps[button].disabled = false;
            }
        }
        isInitFinished.value = true;
    });


    function setActiveButton(button: string) {
        if (buttons.value.includes(button)) {
        activeButton.value = button;
        emits('update:modelValue', button);
        }
    }

    function getButtonsClasses(button: string) {
        const index = buttons.value.indexOf(button);
        const lenght = buttons.value.length;
        if ( lenght === 1 ) {
            return 'rounded'
        } else if ( lenght === 2 && index === 0 ) {
            return 'rounded-left-with-right-border'
        } else if ( index === 0 ) {
            return 'rounded-left'
        } else if ( index === lenght - 1 ) {
            return 'rounded-right'
        } else {
            return 'no-rounded'
        }
    }

</script>