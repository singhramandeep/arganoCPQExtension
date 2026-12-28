# Configuration attributes

The optional **Step 6: Get Configuration Attributes** gets the attributes and array sets of the product families you choose. Scripts of rules in configuration then get suggestions, hover and checks of names.

## Which attributes a script can use

The ones of its own product and of every level above it: model, product line, product family, and All Products. Never those of another product.

## The page of a product

Click a product under **Configuration Attributes** in the CPQ Explorer.

![Configuration attributes of a product](../images/config-attributes.webp)

It shows label, variable name, type, required, status and number of uses, by level and array set. **Show Options** reads the options of one menu from CPQ. They are not saved.

## Checks

| You see | Why |
| --- | --- |
| A warning on a name | The product and all levels above it are known, and none has this attribute |
| A blue hint on a name | The attributes of All Products are not certain, so the name can still be right |
| Nothing | Attributes of this product could not all be read |
| `attribute-type` | The value has another type than the attribute, for example `quantity = "5";` for an Integer |

The extension recognises the attributes of All Products when you got at least three product families, and one of them has no attributes of its own.

Scripts of configuration are copies in the [Open Workspace](open-workspace.md).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
