//! Host service actions: the runtime forwards `host` actions to the embedding
//! host, stores results into state, and reports failures as diagnostics.

use mun_runtime::{HostServices, Runtime, RuntimeDiagnostic};
use serde_json::{Value, json};
use std::{cell::RefCell, rc::Rc};

const PROGRAM: &str = r##"{
  "version": 1, "sourceLanguage": "mun", "entry": "Host",
  "states": [
    { "name": "path", "initial": "~/notes" },
    { "name": "content", "initial": "" }
  ],
  "root": {
    "kind": "window",
    "id": "window",
    "title": "Host",
    "child": {
      "kind": "column",
      "id": "column",
      "children": [
        {
          "kind": "action",
          "id": "read",
          "label": "Read",
          "accessibility": { "role": "button", "label": "Read" },
          "action": {
            "kind": "sequence",
            "actions": [
              { "kind": "host", "service": "files", "operation": "writeText", "arguments": [ { "kind": "state", "state": "path" }, { "kind": "literal", "value": "hello" } ] },
              { "kind": "host", "service": "files", "operation": "readText", "arguments": [ { "kind": "state", "state": "path" } ], "state": "content" }
            ]
          }
        },
        {
          "kind": "action",
          "id": "missing",
          "label": "Missing",
          "accessibility": { "role": "button", "label": "Missing" },
          "action": { "kind": "host", "service": "files", "operation": "readText", "arguments": [ { "kind": "literal", "value": "/nowhere" } ], "state": "content" }
        }
      ]
    }
  }
}"##;

#[derive(Default)]
struct FakeHost {
    calls: Rc<RefCell<Vec<(String, String, Vec<Value>)>>>,
}

impl HostServices for FakeHost {
    fn call(
        &mut self,
        service: &str,
        operation: &str,
        arguments: &[Value],
    ) -> Result<Value, String> {
        self.calls.borrow_mut().push((
            service.to_string(),
            operation.to_string(),
            arguments.to_vec(),
        ));
        match (service, operation) {
            ("files", "writeText") => Ok(Value::Null),
            ("files", "readText") if arguments[0] == json!("~/notes") => Ok(json!("hello")),
            _ => Err("no such file".to_string()),
        }
    }
}

#[test]
fn host_actions_call_the_host_and_store_results() {
    let mut runtime = Runtime::from_json(PROGRAM).expect("valid program");
    let calls = Rc::new(RefCell::new(Vec::new()));
    runtime.set_host_services(Box::new(FakeHost {
        calls: calls.clone(),
    }));

    assert!(runtime.activate_action("read").is_some());
    assert_eq!(runtime.state_value("content"), Some(&json!("hello")));
    let calls = calls.borrow();
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0].1, "writeText");
    assert_eq!(calls[0].2, vec![json!("~/notes"), json!("hello")]);
    assert_eq!(calls[1].1, "readText");
}

#[test]
fn failed_host_calls_leave_state_and_report_a_diagnostic() {
    let mut runtime = Runtime::from_json(PROGRAM).expect("valid program");
    runtime.set_host_services(Box::new(FakeHost::default()));
    runtime.activate_action("missing");
    assert_eq!(runtime.state_value("content"), Some(&json!("")));
    let diagnostics = runtime.take_diagnostics();
    assert!(matches!(
        diagnostics.as_slice(),
        [RuntimeDiagnostic::HostServiceFailed { service, operation, .. }] if service == "files" && operation == "readText"
    ));
}

#[test]
fn without_a_host_every_call_is_a_diagnostic() {
    let mut runtime = Runtime::from_json(PROGRAM).expect("valid program");
    runtime.activate_action("read");
    assert_eq!(runtime.take_diagnostics().len(), 2);
}
