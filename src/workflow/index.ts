import type { WorkflowEvent, WorkflowModel, WorkflowTransition } from "../contract";

export function createWorkflow(): WorkflowModel {
  throw new Error("not implemented");
}

export function transition(_model: WorkflowModel, _event: WorkflowEvent): WorkflowTransition {
  throw new Error("not implemented");
}
