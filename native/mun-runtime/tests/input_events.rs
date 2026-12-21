//! `.onKeyPress`, `.onContinuousHover` and `if` in actions, on the program
//! compiled from `tests/fixtures/input-events/App.mun`.
use mun_runtime::*;

const PROGRAM: &str = include_str!("fixtures/input-events.json");
const SIZE: [f32; 2] = [400.0, 300.0];

fn send(runtime: &mut Runtime, event: InputEvent) -> InputOutcome {
    runtime.handle_input(event, SIZE[0], SIZE[1]).unwrap()
}

fn key(runtime: &mut Runtime, logical: LogicalKey, state: KeyState, repeat: bool) -> InputOutcome {
    send(
        runtime,
        InputEvent::Key {
            logical,
            physical: PhysicalKey::Unidentified,
            state,
            repeat,
        },
    )
}

fn labels(runtime: &Runtime) -> Vec<String> {
    let tree = runtime.build_accessibility_tree(SIZE[0], SIZE[1]).unwrap();
    tree.nodes
        .iter()
        .filter_map(|node| node.label.clone())
        .collect()
}

fn shows(runtime: &Runtime, label: &str) {
    let labels = labels(runtime);
    assert!(
        labels.iter().any(|item| item == label),
        "{label} not in {labels:?}"
    );
}

#[test]
fn keys_run_the_innermost_handler_and_every_conditional_branch() {
    let mut runtime = Runtime::from_json(PROGRAM).unwrap();
    let right = LogicalKey::ArrowRight;
    assert!(key(&mut runtime, right.clone(), KeyState::Pressed, false).handled);
    shows(&runtime, "steps 1 held true inner 0");
    key(&mut runtime, right.clone(), KeyState::Pressed, true);
    key(&mut runtime, right.clone(), KeyState::Pressed, true);
    shows(&runtime, "steps 12 held true inner 0");
    key(&mut runtime, right.clone(), KeyState::Released, false);
    shows(&runtime, "steps 12 held false inner 0");
    key(&mut runtime, right, KeyState::Pressed, false);
    shows(&runtime, "steps 0 held true inner 0");
    key(
        &mut runtime,
        LogicalKey::Character("i".into()),
        KeyState::Pressed,
        false,
    );
    shows(&runtime, "steps 0 held true inner 1");
}

#[test]
fn a_focused_text_field_keeps_its_keys() {
    let mut runtime = Runtime::from_json(PROGRAM).unwrap();
    key(&mut runtime, LogicalKey::Tab, KeyState::Pressed, false);
    key(
        &mut runtime,
        LogicalKey::ArrowRight,
        KeyState::Pressed,
        false,
    );
    key(
        &mut runtime,
        LogicalKey::Character("i".into()),
        KeyState::Pressed,
        false,
    );
    shows(&runtime, "steps 0 held false inner 0");
}

#[test]
fn hover_reports_local_positions_and_then_leaving() {
    let mut runtime = Runtime::from_json(PROGRAM).unwrap();
    let tree = runtime.build_accessibility_tree(SIZE[0], SIZE[1]).unwrap();
    let button = tree
        .nodes
        .iter()
        .find(|node| node.label.as_deref() == Some("Press"))
        .unwrap()
        .bounds;
    let [x, y] = [button.x, button.y + button.height];
    let mut to = |x: f32, y: f32| {
        send(
            &mut runtime,
            InputEvent::PointerMoved {
                pointer: PointerId::MOUSE,
                position: InputPoint::new(x, y),
            },
        );
        labels(&runtime)
            .into_iter()
            .find(|label| label.starts_with("hover"))
            .unwrap()
    };
    assert_eq!(to(x + 30.0, y + 40.0), "hover true 30 40");
    assert_eq!(to(x + 30.0, y + 120.0), "hover false 30 40");
}
