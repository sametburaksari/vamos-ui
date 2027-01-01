import * as React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Alert, Avatar, Badge, Button, Card, CardBody, CardHeader, Checkbox, EmptyState, Field, IconButton, Input, Item, ItemList, Separator, Skeleton, Switch, Text, Textarea, useTheme, VamosProvider } from "./index";

describe("Button", () => {
  it("runs onPress, and not while disabled or loading", async () => {
    const press = vi.fn();
    const { rerender } = render(<Button onPress={press}>Save</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(press).toHaveBeenCalledTimes(1);
    rerender(<Button onPress={press} disabled>Save</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Save" }), { pointerEventsCheck: 0 });
    rerender(<Button onPress={press} loading loadingText="Saving…">Save</Button>);
    const busy = screen.getByRole("button", { name: "Saving…" });
    await userEvent.click(busy, { pointerEventsCheck: 0 });
    expect(press).toHaveBeenCalledTimes(1);
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toHaveAttribute("aria-disabled", "true");
  });

  it("gives icons the text colour, and icon buttons a name", () => {
    const icon = vi.fn(() => null);
    render(
      <VamosProvider mode="light" accent="ocean">
        <Button variant="primary" leading={icon}>Add</Button>
        <IconButton label="Delete">{icon}</IconButton>
      </VamosProvider>,
    );
    expect(icon).toHaveBeenCalledWith({ color: "#ffffff", size: 18 });
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });
});

describe("Field and Input", () => {
  it("names the input and announces the error instead of the hint", async () => {
    const change = vi.fn();
    const { rerender } = render(<Field label="Email" hint="For the receipt" required><Input onChangeText={change} /></Field>);
    const input = screen.getByRole("textbox", { name: "Email" });
    expect(input).toHaveAttribute("aria-required", "true");
    await userEvent.type(input, "a@b");
    expect(change).toHaveBeenLastCalledWith("a@b");
    rerender(<Field label="Email" hint="For the receipt" error={["Enter an email address", "x"]} required><Input onChangeText={change} /></Field>);
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an email address");
    expect(screen.queryByText("For the receipt")).toBeNull();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveValue("a@b");
  });

  it("clears, counts, and stays controlled", async () => {
    function Controlled() {
      const [v, setV] = React.useState("abc");
      return <Input aria-label="Code" value={v} onChangeText={setV} clearable showCount maxLength={10} />;
    }
    render(<Controlled />);
    expect(screen.getByText("3 / 10")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByRole("textbox", { name: "Code" })).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("passes disabled and readOnly down", () => {
    render(<><Field label="A" readOnly><Input /></Field><Field label="B" disabled><Textarea /></Field></>);
    expect(screen.getByRole("textbox", { name: "A" })).toHaveAttribute("readonly");
    expect(screen.getByRole("textbox", { name: "B" })).toHaveAttribute("aria-disabled", "true");
  });
});

describe("Switch and Checkbox", () => {
  it("toggles from the control and from the label", async () => {
    const change = vi.fn();
    render(<Switch label="Order updates" onCheckedChange={change} />);
    await userEvent.click(screen.getByRole("switch", { name: "Order updates" }));
    expect(change).toHaveBeenLastCalledWith(true);
    await userEvent.click(screen.getByText("Order updates"));
    expect(change).toHaveBeenLastCalledWith(false);
  });

  it("locks the switch while saving", async () => {
    const change = vi.fn();
    render(<Switch label="Updates" loading onCheckedChange={change} />);
    await userEvent.click(screen.getByText("Updates"), { pointerEventsCheck: 0 });
    expect(change).not.toHaveBeenCalled();
  });

  it("goes from mixed to checked to unchecked", async () => {
    render(<Checkbox label="All" defaultChecked="indeterminate" />);
    const box = screen.getByRole("checkbox", { name: "All" });
    expect(box).toHaveAttribute("aria-checked", "mixed");
    await userEvent.click(box);
    expect(box).toHaveAttribute("aria-checked", "true");
    await userEvent.click(box);
    expect(box).toHaveAttribute("aria-checked", "false");
  });
});

describe("display", () => {
  it("speaks Turkish when asked, including initials", async () => {
    const remove = vi.fn();
    render(
      <VamosProvider locale="tr">
        <Badge onRemove={remove}>Yeni</Badge>
        <Badge count={1250} max={999} />
        <EmptyState kind="error" onRetry={() => {}} />
        <Avatar name="ilker şahin" />
        <Alert title="Bilgi" onDismiss={() => {}} live="polite" />
      </VamosProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Yeni kaldır" }));
    expect(remove).toHaveBeenCalled();
    expect(screen.getByText("999+")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tekrar dene" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "ilker şahin" })).toHaveTextContent("İŞ");
    expect(screen.getByRole("button", { name: "Kapat" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Bilgi");
  });

  it("makes cards and rows one button only when they can be pressed", async () => {
    const open = vi.fn();
    render(
      <>
        <Card><CardHeader title="Plain" /><CardBody loading /></Card>
        <Card onPress={open} aria-label="Order 12"><CardBody>Two items</CardBody></Card>
        <ItemList><Item title="Deniz" onPress={open} /><Item title="Ada" /></ItemList>
      </>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Plain" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Order 12" }));
    await userEvent.click(screen.getByRole("button", { name: "Deniz" }));
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("works without a provider and re-themes a nested part", () => {
    const Probe = ({ id }: { id: string }) => <Text testID={id}>{useTheme().mode}</Text>;
    render(<><Probe id="none" /><VamosProvider mode="light"><VamosProvider mode="dark"><Probe id="inner" /><Skeleton /><Separator label="or" /></VamosProvider></VamosProvider></>);
    expect(screen.getByTestId("none")).toHaveTextContent("light");
    expect(screen.getByTestId("inner")).toHaveTextContent("dark");
  });
});
