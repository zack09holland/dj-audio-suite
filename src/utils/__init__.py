import pkgutil
import importlib

package_name = __name__
__all__ = []  # Explicitly define functions for Pylance

# pkgutil.iter_modules (rather than os.listdir on __file__'s directory) also
# works when this package is frozen into a PyInstaller bundle, where the .py
# files don't exist as loose files on disk.
for _, module_suffix, _ in pkgutil.iter_modules(__path__):
    module = importlib.import_module(f"{package_name}.{module_suffix}")

    # Get all functions from the module
    for attr_name in dir(module):
        attr = getattr(module, attr_name)
        if callable(attr) and not attr_name.startswith("_"):  # Ignore private functions
            globals()[attr_name] = attr
            __all__.append(attr_name)  # Add to explicit export list
