# Supported Script types: Configuration
tags: script type rule group configuration rule constraint recommendation pricing hiding attribute flow recommended item price amount include comment condition action return type product family product line model level location

A configuration script has the location `<Script type> : <products> : <Rule group> (<name of the rule>)`, for example `Configuration Rule Condition : allEquipment:lamps : Hiding Attribute Rule (Hide dimmer)`. The text before the bracket is the **Rule group**. Commerce has its own list: `37-supported-script-types-commerce.md`.

**Confirmed** means that Oracle's help or a working site shows it. **Not confirmed** means: do not guess. Read the text above the editor on the CPQ page of that script, which names the expected return value, or ask the user.

## Return values
| Rule group | Script type | Returns | State |
|---|---|---|---|
| Constraint Rule | Configuration Rule Condition | Boolean, `true` = the rule applies | Confirmed |
| | Configuration Rule Action | likely the format in `25-config-rules.md`, or the values of one attribute | Not confirmed |
| | Configuration Rule Action Comment | likely text | Not confirmed |
| Recommendation Rule | Configuration Rule Condition | Boolean | Confirmed |
| | Configuration Rule Action | likely the value of the attribute; an array for a column of an array set, see `29-config-arraysets.md` | Not confirmed |
| Pricing Rule | Configuration Rule Condition | Boolean | Confirmed |
| | Configuration Price Amount | likely a number | Not confirmed |
| | Configuration Price Include | unknown | Not confirmed |
| | Configuration Rule Comment - Price Comment | likely text | Not confirmed |
| Hiding Attribute Rule | Configuration Rule Condition | Boolean, `true` = hide | Confirmed |
| Configuration Flow Rule | Configuration Rule Condition | Boolean | Confirmed |
| Recommended Items Rule | Configuration Recommended Item | likely text: parts with their quantity and comment, joined with `|^|` | Not confirmed |

The extension checks only the confirmed return values, as a warning, in the Open Workspace.

## Product levels: which attributes a script can use
The products in the location give the level of the rule:

| Location | Level |
|---|---|
| `allEquipment` | All Products |
| `allEquipment:lamps` | Product Family |
| `allEquipment:lamps:desk` | Product Line |
| `allEquipment:lamps:desk:small` | Model |

A script can use the attributes of its own level and of **every level above it**, never the other way around:

| Rule at | Can use the attributes of |
|---|---|
| Model | that model, its product line, its product family and All Products |
| Product Line | that line, its product family and All Products |
| Product Family | that family and All Products |
| All Products | All Products only |

- A rule of model `small` cannot use an attribute of model `large`, even in the same product line. The same goes for two lines or two families.
- A rule of a product line cannot use an attribute that belongs to one of its models.
- Put a rule that several models need at the level that they share.

## Finding the names
- `argano_bml_find_attribute` with `filePath` of the script, or with `level` `configuration` and `product`, gives the names, types and number of uses for one product. It needs **Get Configuration Attributes**.
- A rule of All Products can only be sure of All Products attributes; the attributes of the families are suggestions.

## Types
Give an attribute only a value of its own type. The editor reports another type as `attribute-type`.

| Type in CPQ | Type in BML | Convert with |
|---|---|---|
| Text, also a menu of the type Text | String | `string(value)` |
| Integer | Integer | `atoi(text)`, or `integer(round(value, 0))` for a Float |
| Float, Currency | Float; an Integer fits too | `atof(text)` |
| Boolean | Boolean | a condition, never the text `"true"` |

An attribute in an array set is an array of that type.

## What they can read
- Configuration attributes, directly by variable name (`panelCount`). An attribute in an array set is an array.
- Util libraries (`util.<name>`) and data tables (`bmql`).
- Never header or line attributes of a commerce process, and no commerce libraries.

## Example: a condition
```bml
return installLocation == "OUTDOOR" and panelCount > 4;
```
