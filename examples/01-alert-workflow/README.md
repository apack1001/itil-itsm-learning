# Demo 01：命令行告警交付

运行 `python3 examples/01-alert-workflow/demo.py`，查看六种合成行为检查：创建、复用、冲突、无数据、响应丢失回查和只读缺失。

该示例只用 Python 标准库，全部状态在内存中。它强调工作终点与重复写入控制，不读取已有数据、不访问数据库或网络。更完整的 Spoke、Action 与 Subflow 演示见 [Demo 02](../02-workflow-studio-mysql-alert/README.md)。
